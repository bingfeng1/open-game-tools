import { createScatteredGroups } from './scatter'
import type {
    BoardGeometry,
    DetachOutcome,
    Difficulty,
    DropOutcome,
    EdgePolarity,
    EdgeSide,
    EngineSnapshot,
    PlacedPiece,
    PuzzleGroup,
    Rect,
    SavedGroup,
    SnapCandidate,
} from './types'

interface EdgeDirection {
    dx: number
    dy: number
    sideA: EdgeSide
    sideB: EdgeSide
}

const CORRECT_EPSILON = 0.01

export class JigsawEngine {
    readonly board: BoardGeometry
    readonly difficulty: Difficulty
    groups: PuzzleGroup[]
    moves: number
    hints: number
    private readonly pieceToGroup = new Map<number, number>()
    private nextGroupId: number

    private constructor(
        board: BoardGeometry,
        groups: PuzzleGroup[],
        moves: number,
        hints: number,
        difficulty: Difficulty,
    ) {
        this.board = board
        this.difficulty = difficulty
        this.groups = groups
        this.moves = moves
        this.hints = hints
        this.nextGroupId = groups.reduce((max, group) => Math.max(max, group.id), 0) + 1
        this.reindex()
    }

    static create(board: BoardGeometry, seed: number, difficulty: Difficulty = 'easy'): JigsawEngine {
        return new JigsawEngine(board, createScatteredGroups(board, seed), 0, 0, difficulty)
    }

    static restore(
        board: BoardGeometry,
        savedGroups: SavedGroup[],
        moves: number,
        hints: number,
        difficulty: Difficulty = 'easy',
    ): JigsawEngine {
        const total = board.pieces.length
        const seen = new Set<number>()
        const groups: PuzzleGroup[] = savedGroups.map((saved, index) => {
            if (!Array.isArray(saved.pieces) || saved.pieces.length === 0) {
                throw new Error('存档中的拼图分组为空')
            }
            const pieces: PlacedPiece[] = saved.pieces.map((piece) => {
                if (
                    !Number.isInteger(piece.id) ||
                    piece.id < 0 ||
                    piece.id >= total ||
                    seen.has(piece.id) ||
                    !Number.isFinite(piece.x) ||
                    !Number.isFinite(piece.y)
                ) {
                    throw new Error('存档中的拼图拼块无效')
                }
                seen.add(piece.id)
                return { id: piece.id, x: piece.x, y: piece.y }
            })
            return { id: total + index, pieces }
        })
        if (seen.size !== total || groups.length === 0) {
            throw new Error('存档没有覆盖全部拼块')
        }
        return new JigsawEngine(
            board,
            groups,
            Math.max(0, Math.floor(moves)),
            Math.max(0, Math.floor(hints)),
            difficulty,
        )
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

    getPlacement(pieceId: number): PlacedPiece | undefined {
        const group = this.getGroupForPiece(pieceId)
        return group?.pieces.find((piece) => piece.id === pieceId)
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

    registerMove(): void {
        this.moves += 1
    }

    registerHint(): void {
        this.hints += 1
    }

    /**
     * 拖动松开前调用；不修改状态。返回让移动组吸到某个静止组所需的额外平移。
     * 简单模式只检查原始相邻拼块；困难模式检查所有方向相反、可以互相咬合的边。
     */
    planSnap(groupId: number, dragX: number, dragY: number, tolerance: number): SnapCandidate | null {
        const moving = this.getGroup(groupId)
        if (!moving || tolerance <= 0) {
            return null
        }
        const candidate =
            this.difficulty === 'easy'
                ? this.planEasySnap(moving, dragX, dragY, tolerance)
                : this.planHardSnap(moving, dragX, dragY, tolerance)
        return candidate
    }

    /**
     * 提交拖放。shiftX/shiftY 是相对已保存位置的最终位移（如果传入候选，已包含吸附修正）。
     * 吸附时保留被拖动组的 id 并放到最上层，返回被吸收的静止组 id。
     */
    applyDrop(
        groupId: number,
        shiftX: number,
        shiftY: number,
        candidate: SnapCandidate | null,
    ): DropOutcome {
        const moving = this.getGroup(groupId)
        if (!moving || !Number.isFinite(shiftX) || !Number.isFinite(shiftY)) {
            return { snapped: false, survivorId: groupId, absorbedIds: [], correctionX: 0, correctionY: 0 }
        }
        for (const piece of moving.pieces) {
            piece.x += shiftX
            piece.y += shiftY
        }
        if (!candidate) {
            return { snapped: false, survivorId: groupId, absorbedIds: [], correctionX: 0, correctionY: 0 }
        }
        const anchor = this.getGroup(candidate.anchorGroupId)
        if (!anchor || anchor.id === groupId) {
            return {
                snapped: false,
                survivorId: groupId,
                absorbedIds: [],
                correctionX: candidate.correctionX,
                correctionY: candidate.correctionY,
            }
        }
        for (const piece of anchor.pieces) {
            moving.pieces.push({ ...piece })
            this.pieceToGroup.set(piece.id, groupId)
        }
        const absorbedIds = [anchor.id]
        this.groups = this.groups.filter((group) => group.id !== groupId && group.id !== anchor.id)
        this.groups.push(moving)
        return {
            snapped: true,
            survivorId: groupId,
            absorbedIds,
            correctionX: candidate.correctionX,
            correctionY: candidate.correctionY,
        }
    }

    /**
     * 双击拆分：只把被点中的那一块从合并组里放出来，其他成员保持原组与原位置。
     * 新组留在同一世界位置，并放到最上层。
     */
    detachPiece(pieceId: number): DetachOutcome | null {
        const group = this.getGroupForPiece(pieceId)
        if (!group || group.pieces.length <= 1) {
            return null
        }
        const index = group.pieces.findIndex((piece) => piece.id === pieceId)
        if (index < 0) {
            return null
        }
        const [detached] = group.pieces.splice(index, 1)
        if (!detached) {
            return null
        }
        const newGroup: PuzzleGroup = {
            id: this.nextGroupId,
            pieces: [{ ...detached }],
        }
        this.nextGroupId += 1
        this.groups.push(newGroup)
        this.pieceToGroup.set(pieceId, newGroup.id)
        return { pieceId, sourceGroupId: group.id, newGroupId: newGroup.id }
    }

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
            for (const placed of group.pieces) {
                for (const neighborId of this.neighborsOf(placed.id)) {
                    const otherId = this.pieceToGroup.get(neighborId)
                    if (otherId !== undefined && otherId !== groupId) {
                        return [groupId, otherId]
                    }
                }
            }
        }
        return null
    }

    /**
     * 移出互相压住的拼图组。用拼块的原始单元格矩形判断重叠（不把相邻凸耳误判为重叠）。
     * 每个重叠连通块保留成员最多的一组（同片数时保留上层组），其余组保持内部布局，
     * 移到所有现有范围右侧的空位。返回被移动的组 id；没有重叠时返回空数组。
     */
    spreadOverlappingGroups(): number[] {
        const { cellW, cellH } = this.board
        const adjacency = new Map<number, Set<number>>()
        for (const group of this.groups) {
            adjacency.set(group.id, new Set())
        }
        for (let i = 0; i < this.groups.length; i += 1) {
            const a = this.groups[i]
            if (!a) {
                continue
            }
            for (let j = i + 1; j < this.groups.length; j += 1) {
                const b = this.groups[j]
                if (!b || !this.groupsOverlapByCells(a, b)) {
                    continue
                }
                adjacency.get(a.id)?.add(b.id)
                adjacency.get(b.id)?.add(a.id)
            }
        }

        const visited = new Set<number>()
        const toMoveIds = new Set<number>()
        for (const group of this.groups) {
            if (visited.has(group.id)) {
                continue
            }
            visited.add(group.id)
            const neighbors = adjacency.get(group.id)
            if (!neighbors || neighbors.size === 0) {
                continue
            }
            const stack = [group.id]
            const componentIds: number[] = []
            while (stack.length > 0) {
                const id = stack.pop()
                if (id === undefined) {
                    continue
                }
                componentIds.push(id)
                for (const nextId of adjacency.get(id) ?? []) {
                    if (!visited.has(nextId)) {
                        visited.add(nextId)
                        stack.push(nextId)
                    }
                }
            }
            const component = new Set(componentIds)
            let keeper: PuzzleGroup | null = null
            // 按 groups 顺序遍历；同片数时后面的组在上层，所以用 >= 保留上层组。
            for (const candidate of this.groups) {
                if (component.has(candidate.id) && (!keeper || candidate.pieces.length >= keeper.pieces.length)) {
                    keeper = candidate
                }
            }
            if (!keeper) {
                continue
            }
            for (const id of componentIds) {
                if (id !== keeper.id) {
                    toMoveIds.add(id)
                }
            }
        }
        if (toMoveIds.size === 0) {
            return []
        }

        const toMove = this.groups.filter((group) => toMoveIds.has(group.id))
        const before = toMove.map((group) => ({ group, bounds: this.getGroupBounds(group) }))
        let maxRight = this.board.width
        let minTop = 0
        let widest = 0
        for (const group of this.groups) {
            const bounds = this.getGroupBounds(group)
            maxRight = Math.max(maxRight, bounds.x + bounds.width)
            minTop = Math.min(minTop, bounds.y)
        }
        for (const item of before) {
            widest = Math.max(widest, item.bounds.width)
        }

        const shortCell = Math.min(cellW, cellH)
        const gap = Math.max(12, shortCell * 0.12)
        const laneWidth = Math.max(widest, this.board.width * 0.55, shortCell * 3)
        const startX = maxRight + gap * 2
        let cursorX = startX
        let cursorY = minTop
        let rowHeight = 0
        const arranged = before.slice().sort((a, b) => b.bounds.height - a.bounds.height || a.bounds.x - b.bounds.x)
        const movedIds: number[] = []
        for (const item of arranged) {
            const { group, bounds } = item
            if (cursorX > startX && cursorX + bounds.width > startX + laneWidth) {
                cursorX = startX
                cursorY += rowHeight + gap
                rowHeight = 0
            }
            const dx = cursorX - bounds.x
            const dy = cursorY - bounds.y
            for (const piece of group.pieces) {
                piece.x += dx
                piece.y += dy
            }
            movedIds.push(group.id)
            cursorX += bounds.width + gap
            rowHeight = Math.max(rowHeight, bounds.height)
        }
        return movedIds
    }

    private getGroupBounds(group: PuzzleGroup): Rect {
        let minX = Number.POSITIVE_INFINITY
        let minY = Number.POSITIVE_INFINITY
        let maxX = Number.NEGATIVE_INFINITY
        let maxY = Number.NEGATIVE_INFINITY
        for (const placed of group.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            minX = Math.min(minX, piece.bbox.x + placed.x)
            minY = Math.min(minY, piece.bbox.y + placed.y)
            maxX = Math.max(maxX, piece.bbox.x + piece.bbox.width + placed.x)
            maxY = Math.max(maxY, piece.bbox.y + piece.bbox.height + placed.y)
        }
        if (!Number.isFinite(minX)) {
            return { x: 0, y: 0, width: 0, height: 0 }
        }
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }

    private groupsOverlapByCells(a: PuzzleGroup, b: PuzzleGroup): boolean {
        const { cellW, cellH } = this.board
        const epsilon = Math.min(cellW, cellH) * 0.008
        for (const placedA of a.pieces) {
            const pieceA = this.board.pieces[placedA.id]
            if (!pieceA) {
                continue
            }
            const ax = pieceA.col * cellW + placedA.x
            const ay = pieceA.row * cellH + placedA.y
            for (const placedB of b.pieces) {
                const pieceB = this.board.pieces[placedB.id]
                if (!pieceB) {
                    continue
                }
                const bx = pieceB.col * cellW + placedB.x
                const by = pieceB.row * cellH + placedB.y
                const overlapW = Math.min(ax + cellW, bx + cellW) - Math.max(ax, bx)
                if (overlapW <= epsilon) {
                    continue
                }
                const overlapH = Math.min(ay + cellH, by + cellH) - Math.max(ay, by)
                if (overlapH > epsilon) {
                    return true
                }
            }
        }
        return false
    }

    getBounds(): Rect {
        let minX = 0
        let minY = 0
        let maxX = this.board.width
        let maxY = this.board.height
        for (const group of this.groups) {
            for (const placed of group.pieces) {
                const piece = this.board.pieces[placed.id]
                if (!piece) {
                    continue
                }
                minX = Math.min(minX, piece.bbox.x + placed.x)
                minY = Math.min(minY, piece.bbox.y + placed.y)
                maxX = Math.max(maxX, piece.bbox.x + piece.bbox.width + placed.x)
                maxY = Math.max(maxY, piece.bbox.y + piece.bbox.height + placed.y)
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
            complete: groupCount === 1 && this.isArrangementCorrect(),
            moves: this.moves,
            hints: this.hints,
        }
    }

    serializeGroups(): SavedGroup[] {
        return this.groups.map((group) => ({
            pieces: group.pieces.map((piece) => ({ id: piece.id, x: piece.x, y: piece.y })),
        }))
    }

    private planEasySnap(
        moving: PuzzleGroup,
        dragX: number,
        dragY: number,
        tolerance: number,
    ): SnapCandidate | null {
        let best: SnapCandidate | null = null
        let bestDistance = Number.POSITIVE_INFINITY
        for (const placed of moving.pieces) {
            for (const neighborId of this.neighborsOf(placed.id)) {
                const neighborGroup = this.getGroupForPiece(neighborId)
                if (!neighborGroup || neighborGroup.id === moving.id) {
                    continue
                }
                const neighbor = neighborGroup.pieces.find((piece) => piece.id === neighborId)
                if (!neighbor) {
                    continue
                }
                const correctionX = neighbor.x - (placed.x + dragX)
                const correctionY = neighbor.y - (placed.y + dragY)
                const distance = Math.hypot(correctionX, correctionY)
                if (distance <= tolerance && distance < bestDistance) {
                    best = { anchorGroupId: neighborGroup.id, correctionX, correctionY }
                    bestDistance = distance
                }
            }
        }
        return best
    }

    private planHardSnap(
        moving: PuzzleGroup,
        dragX: number,
        dragY: number,
        tolerance: number,
    ): SnapCandidate | null {
        const { cellW, cellH } = this.board
        const directions: EdgeDirection[] = [
            { dx: cellW, dy: 0, sideA: 'right', sideB: 'left' },
            { dx: -cellW, dy: 0, sideA: 'left', sideB: 'right' },
            { dx: 0, dy: cellH, sideA: 'bottom', sideB: 'top' },
            { dx: 0, dy: -cellH, sideA: 'top', sideB: 'bottom' },
        ]
        let best: SnapCandidate | null = null
        let bestDistance = Number.POSITIVE_INFINITY

        for (const anchorGroup of this.groups) {
            if (anchorGroup.id === moving.id) {
                continue
            }
            for (const movingPiece of moving.pieces) {
                const pieceA = this.board.pieces[movingPiece.id]
                if (!pieceA) {
                    continue
                }
                for (const anchorPiece of anchorGroup.pieces) {
                    const pieceB = this.board.pieces[anchorPiece.id]
                    if (!pieceB) {
                        continue
                    }
                    for (const direction of directions) {
                        if (!edgesFit(pieceA.edges[direction.sideA], pieceB.edges[direction.sideB])) {
                            continue
                        }
                        const targetTranslationX =
                            pieceB.col * cellW + anchorPiece.x - pieceA.col * cellW - direction.dx
                        const targetTranslationY =
                            pieceB.row * cellH + anchorPiece.y - pieceA.row * cellH - direction.dy
                        const correctionX = targetTranslationX - (movingPiece.x + dragX)
                        const correctionY = targetTranslationY - (movingPiece.y + dragY)
                        const distance = Math.hypot(correctionX, correctionY)
                        if (distance > tolerance || distance >= bestDistance) {
                            continue
                        }
                        if (!this.canPlace(moving, dragX + correctionX, dragY + correctionY)) {
                            continue
                        }
                        best = { anchorGroupId: anchorGroup.id, correctionX, correctionY }
                        bestDistance = distance
                    }
                }
            }
        }
        return best
    }

    /**
     * 困难模式合并前的轻量防冲突检查：拼格不能重叠；其他新相邻边不能凸耳撞凸耳/平边。
     */
    private canPlace(moving: PuzzleGroup, shiftX: number, shiftY: number): boolean {
        const { cellW, cellH } = this.board
        const stationaryCells = new Map<string, PlacedPiece>()
        for (const group of this.groups) {
            if (group.id === moving.id) {
                continue
            }
            for (const placed of group.pieces) {
                const piece = this.board.pieces[placed.id]
                if (piece) {
                    stationaryCells.set(cellKey(piece.col * cellW + placed.x, piece.row * cellH + placed.y), placed)
                }
            }
        }
        for (const placed of moving.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const x = piece.col * cellW + placed.x + shiftX
            const y = piece.row * cellH + placed.y + shiftY
            if (stationaryCells.has(cellKey(x, y))) {
                return false
            }
            const checks: Array<[number, number, EdgeSide, EdgeSide]> = [
                [cellW, 0, 'right', 'left'],
                [-cellW, 0, 'left', 'right'],
                [0, cellH, 'bottom', 'top'],
                [0, -cellH, 'top', 'bottom'],
            ]
            for (const [dx, dy, sideA, sideB] of checks) {
                const other = stationaryCells.get(cellKey(x + dx, y + dy))
                if (!other) {
                    continue
                }
                const otherPiece = this.board.pieces[other.id]
                if (otherPiece && edgesClash(piece.edges[sideA], otherPiece.edges[sideB])) {
                    return false
                }
            }
        }
        return true
    }

    private isArrangementCorrect(): boolean {
        if (this.groups.length !== 1 || this.total === 0) {
            return false
        }
        const first = this.groups[0]?.pieces[0]
        if (!first) {
            return false
        }
        return this.groups[0].pieces.every(
            (piece) =>
                Math.abs(piece.x - first.x) < CORRECT_EPSILON && Math.abs(piece.y - first.y) < CORRECT_EPSILON,
        )
    }

    private reindex(): void {
        this.pieceToGroup.clear()
        for (const group of this.groups) {
            for (const piece of group.pieces) {
                this.pieceToGroup.set(piece.id, group.id)
            }
        }
    }
}

function cellKey(x: number, y: number): string {
    return `${Math.round(x * 1000)}:${Math.round(y * 1000)}`
}

function edgesFit(a: EdgePolarity, b: EdgePolarity): boolean {
    return (a === 'tab' && b === 'blank') || (a === 'blank' && b === 'tab')
}

function edgesClash(a: EdgePolarity, b: EdgePolarity): boolean {
    return (a === 'tab' && b !== 'blank') || (b === 'tab' && a !== 'blank')
}
