import type {
    BoardGeometry,
    EngineSnapshot,
    PuzzleGroup,
    Rect,
    SavedGroup,
} from './types'
import { createScatteredGroups } from './scatter'

export interface SnapOutcome {
    snapped: boolean
    survivorId: number
    targetX: number
    targetY: number
    absorbedIds: number[]
}


export class JigsawEngine {
    readonly board: BoardGeometry
    groups: PuzzleGroup[]
    moves: number
    hints: number
    private readonly pieceToGroup = new Map<number, number>()

    private constructor(board: BoardGeometry, groups: PuzzleGroup[], moves: number, hints: number) {
        this.board = board
        this.groups = groups
        this.moves = moves
        this.hints = hints
        this.reindex()
    }

    static create(board: BoardGeometry, seed: number): JigsawEngine {
        return new JigsawEngine(board, createScatteredGroups(board, seed), 0, 0)
    }

    static restore(
        board: BoardGeometry,
        savedGroups: SavedGroup[],
        moves: number,
        hints: number,
    ): JigsawEngine {
        const total = board.pieces.length
        const seen = new Set<number>()
        const groups: PuzzleGroup[] = savedGroups.map((saved, index) => {
            if (!Array.isArray(saved.pieceIds) || saved.pieceIds.length === 0) {
                throw new Error('存档中的拼图分组为空')
            }
            if (!Number.isFinite(saved.dx) || !Number.isFinite(saved.dy)) {
                throw new Error('存档中的拼图位置无效')
            }
            for (const pieceId of saved.pieceIds) {
                if (!Number.isInteger(pieceId) || pieceId < 0 || pieceId >= total || seen.has(pieceId)) {
                    throw new Error('存档中的拼图拼块重复或越界')
                }
                seen.add(pieceId)
            }
            return {
                id: total + index,
                pieceIds: saved.pieceIds.slice(),
                x: saved.dx,
                y: saved.dy,
            }
        })
        if (seen.size !== total || groups.length === 0) {
            throw new Error('存档没有覆盖全部拼块')
        }
        return new JigsawEngine(board, groups, Math.max(0, Math.floor(moves)), Math.max(0, Math.floor(hints)))
    }

    get total(): number {
        return this.board.pieces.length
    }

    getGroup(groupId: number): PuzzleGroup | undefined {
        return this.groups.find((group) => group.id === groupId)
    }

    getGroupForPiece(pieceId: number): PuzzleGroup | undefined {
        const id = this.pieceToGroup.get(pieceId)
        return id === undefined ? undefined : this.getGroup(id)
    }

    neighborsOf(pieceId: number): number[] {
        const piece = this.board.pieces[pieceId]
        if (!piece) {
            return []
        }
        const result: number[] = []
        if (piece.row > 0) {
            result.push(pieceId - this.board.cols)
        }
        if (piece.row < this.board.rows - 1) {
            result.push(pieceId + this.board.cols)
        }
        if (piece.col > 0) {
            result.push(pieceId - 1)
        }
        if (piece.col < this.board.cols - 1) {
            result.push(pieceId + 1)
        }
        return result
    }

    bringToTop(groupId: number): void {
        const index = this.groups.findIndex((group) => group.id === groupId)
        if (index < 0 || index === this.groups.length - 1) {
            return
        }
        const [group] = this.groups.splice(index, 1)
        if (group) {
            this.groups.push(group)
        }
    }

    setGroupPosition(groupId: number, x: number, y: number): void {
        const group = this.getGroup(groupId)
        if (group && Number.isFinite(x) && Number.isFinite(y)) {
            group.x = x
            group.y = y
        }
    }

    registerMove(): void {
        this.moves += 1
    }

    registerHint(): void {
        this.hints += 1
    }

    /**
     * 松手时调用。只有本来相邻的两组，其偏移差在 tolerance 内才可能吸附。
     * 锚点是误差最小的邻接组；返回被合并的旧组 id 供场景做 Tween 和节点迁移。
     */
    trySnap(groupId: number, tolerance: number): SnapOutcome {
        const moving = this.getGroup(groupId)
        const noSnap: SnapOutcome = {
            snapped: false,
            survivorId: groupId,
            targetX: moving?.x ?? 0,
            targetY: moving?.y ?? 0,
            absorbedIds: [],
        }
        if (!moving || tolerance <= 0) {
            return noSnap
        }

        let anchor: PuzzleGroup | null = null
        let bestDistance = Number.POSITIVE_INFINITY
        for (const pieceId of moving.pieceIds) {
            for (const neighborId of this.neighborsOf(pieceId)) {
                const otherId = this.pieceToGroup.get(neighborId)
                if (otherId === undefined || otherId === groupId) {
                    continue
                }
                const other = this.getGroup(otherId)
                if (!other) {
                    continue
                }
                const distance = Math.hypot(moving.x - other.x, moving.y - other.y)
                if (distance <= tolerance && distance < bestDistance) {
                    anchor = other
                    bestDistance = distance
                }
            }
        }
        if (!anchor) {
            return noSnap
        }

        const targetX = anchor.x
        const targetY = anchor.y
        const affected = new Set<number>([groupId])
        const queue: number[] = [groupId]

        // 以锚点偏移量为基准，把连接得上的邻接组（误差仍在阈值内）一起吸收。
        while (queue.length > 0) {
            const currentId = queue.pop()
            if (currentId === undefined) {
                break
            }
            const current = this.getGroup(currentId)
            if (!current) {
                continue
            }
            for (const pieceId of current.pieceIds) {
                for (const neighborId of this.neighborsOf(pieceId)) {
                    const otherId = this.pieceToGroup.get(neighborId)
                    if (otherId === undefined || affected.has(otherId)) {
                        continue
                    }
                    const other = this.getGroup(otherId)
                    if (!other) {
                        continue
                    }
                    if (Math.hypot(other.x - targetX, other.y - targetY) <= tolerance) {
                        affected.add(otherId)
                        queue.push(otherId)
                    }
                }
            }
        }

        const survivor = this.getGroup(groupId)
        if (!survivor) {
            return noSnap
        }
        const absorbedIds = [...affected].filter((id) => id !== groupId)
        for (const absorbedId of absorbedIds) {
            const absorbed = this.getGroup(absorbedId)
            if (!absorbed) {
                continue
            }
            for (const pieceId of absorbed.pieceIds) {
                survivor.pieceIds.push(pieceId)
                this.pieceToGroup.set(pieceId, groupId)
            }
        }

        survivor.x = targetX
        survivor.y = targetY
        const absorbedSet = new Set(absorbedIds)
        this.groups = this.groups.filter((group) => !absorbedSet.has(group.id))
        this.bringToTop(groupId)

        return { snapped: true, survivorId: groupId, targetX, targetY, absorbedIds }
    }

    /**
     * 有选中组时先找它的未接合邻组；否则按 z 序找任意未接合邻接对。
     */
    chooseHintPair(selectedGroupId: number | null): [number, number] | null {
        const groupIds = this.groups.map((group) => group.id)
        if (selectedGroupId !== null && this.getGroup(selectedGroupId)) {
            groupIds.splice(groupIds.indexOf(selectedGroupId), 1)
            groupIds.unshift(selectedGroupId)
        }
        for (const groupId of groupIds) {
            const group = this.getGroup(groupId)
            if (!group) {
                continue
            }
            for (const pieceId of group.pieceIds) {
                for (const neighborId of this.neighborsOf(pieceId)) {
                    const otherId = this.pieceToGroup.get(neighborId)
                    if (otherId !== undefined && otherId !== groupId) {
                        return [groupId, otherId]
                    }
                }
            }
        }
        return null
    }

    /** 所有拼图组当前占用的世界坐标包围盒，包含画框。 */
    getBounds(): Rect {
        let minX = 0
        let minY = 0
        let maxX = this.board.width
        let maxY = this.board.height
        for (const group of this.groups) {
            for (const pieceId of group.pieceIds) {
                const piece = this.board.pieces[pieceId]
                if (!piece) {
                    continue
                }
                minX = Math.min(minX, piece.bbox.x + group.x)
                minY = Math.min(minY, piece.bbox.y + group.y)
                maxX = Math.max(maxX, piece.bbox.x + piece.bbox.width + group.x)
                maxY = Math.max(maxY, piece.bbox.y + piece.bbox.height + group.y)
            }
        }
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }

    snapshot(): EngineSnapshot {
        const total = this.total
        const groupCount = this.groups.length
        const connected = Math.max(0, total - groupCount)
        return {
            total,
            groupCount,
            connected,
            progress: total <= 1 ? 1 : connected / (total - 1),
            complete: groupCount === 1,
            moves: this.moves,
            hints: this.hints,
        }
    }

    serializeGroups(): SavedGroup[] {
        return this.groups.map((group) => ({
            pieceIds: group.pieceIds.slice(),
            dx: group.x,
            dy: group.y,
        }))
    }

    private reindex(): void {
        this.pieceToGroup.clear()
        for (const group of this.groups) {
            for (const pieceId of group.pieceIds) {
                this.pieceToGroup.set(pieceId, group.id)
            }
        }
    }
}
