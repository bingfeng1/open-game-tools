import type {
    BoardGeometry,
    EngineSnapshot,
    PuzzleGroup,
    Rect,
    SavedGroup,
} from './types'
import { createRng, shuffleInPlace } from './random'

export interface SnapOutcome {
    snapped: boolean
    survivorId: number
    targetX: number
    targetY: number
    absorbedIds: number[]
}

const SCATTER_SEED_SALT = 0x9e3779b9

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

/**
 * 初始散落：拼块是独立组，打乱顺序后放到画框外的环形槽位中。
 * 槽位由图片、边界尺寸决定，同一 seed 的结果完全一致。
 */
export function createScatteredGroups(board: BoardGeometry, seed: number): PuzzleGroup[] {
    const rng = createRng((seed ^ SCATTER_SEED_SALT) >>> 0)
    const total = board.pieces.length
    const maxPieceWidth = Math.max(...board.pieces.map((piece) => piece.bbox.width))
    const maxPieceHeight = Math.max(...board.pieces.map((piece) => piece.bbox.height))
    const gap = Math.max(4, Math.min(board.cellW, board.cellH) * 0.07)
    const slotW = maxPieceWidth + gap
    const slotH = maxPieceHeight + gap
    const slots = findScatterSlots(board, total, slotW, slotH, gap)

    const shuffledSlots = shuffleInPlace(slots.slice(), rng)
    const pieceOrder = board.pieces.map((piece) => piece.id)
    shuffleInPlace(pieceOrder, rng)

    return pieceOrder.map((pieceId, index) => {
        const piece = board.pieces[pieceId]
        const slot = shuffledSlots[index % shuffledSlots.length]
        if (!piece || !slot) {
            throw new Error('无法为拼图分配初始位置')
        }
        const slotCenterX = slot.x + slot.width / 2
        const slotCenterY = slot.y + slot.height / 2
        const pieceCenterX = piece.bbox.x + piece.bbox.width / 2
        const pieceCenterY = piece.bbox.y + piece.bbox.height / 2
        return {
            id: pieceId,
            pieceIds: [pieceId],
            x: slotCenterX - pieceCenterX,
            y: slotCenterY - pieceCenterY,
        }
    })
}

function findScatterSlots(
    board: BoardGeometry,
    count: number,
    slotW: number,
    slotH: number,
    gap: number,
): Rect[] {
    let margin = Math.max(slotW, slotH) * 0.8
    for (let attempt = 0; attempt < 80; attempt += 1) {
        const slots = slotsAroundBoard(board, margin, slotW, slotH, gap)
        if (slots.length >= count) {
            return slots
        }
        margin *= 1.14
    }
    throw new Error('拼图桌空间不足，无法散落全部拼块')
}

function slotsAroundBoard(board: BoardGeometry, margin: number, slotW: number, slotH: number, gap: number): Rect[] {
    const worldW = board.width + margin * 2
    const worldH = board.height + margin * 2
    const columns = Math.floor(worldW / slotW)
    const rows = Math.floor(worldH / slotH)
    if (columns < 1 || rows < 1) {
        return []
    }
    const startX = -margin + (worldW - columns * slotW) / 2
    const startY = -margin + (worldH - rows * slotH) / 2
    const exclusion: Rect = {
        x: -gap * 0.3,
        y: -gap * 0.3,
        width: board.width + gap * 0.6,
        height: board.height + gap * 0.6,
    }
    const slots: Rect[] = []

    for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < columns; col += 1) {
            const rect: Rect = {
                x: startX + col * slotW,
                y: startY + row * slotH,
                width: slotW - gap,
                height: slotH - gap,
            }
            if (!rectsIntersect(rect, exclusion)) {
                slots.push(rect)
            }
        }
    }
    return slots
}

function rectsIntersect(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}
