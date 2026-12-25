import { packRectangles } from './packing'
import {
    EDGE_SIDES,
    normalizeRotation,
    oppositeSide,
    orientedCellSize,
    orientedEdges,
    pieceGridCenter,
    placedCellRect,
    placedVisualBounds,
    rotateVector,
} from './rotation'
import { createScatteredGroups, getScatterArrangeSlots, getWorkspacePaneBoundaryX } from './scatter'
import type {
    BoardGeometry,
    DetachOutcome,
    Difficulty,
    DropOutcome,
    EdgePolarity,
    EngineSnapshot,
    PlacedPiece,
    PuzzleFrame,
    PuzzleGroup,
    Rect,
    SavedGroup,
    ScatterOrientation,
    SnapCandidate,
} from './types'

interface MovingGroupPlacement {
    group: PuzzleGroup
    bounds: Rect
    dx: number
    dy: number
}

export interface FrameSnapCandidate {
    correctionX: number
    correctionY: number
    kind: 'edge' | 'corner'
}

const CORRECT_EPSILON = 0.01

export class JigsawEngine {
    readonly board: BoardGeometry
    readonly difficulty: Difficulty
    groups: PuzzleGroup[]
    frames: PuzzleFrame[]
    moves: number
    hints: number
    private readonly pieceToGroup = new Map<number, number>()
    private nextGroupId: number
    private nextFrameId: number

    private constructor(
        board: BoardGeometry,
        groups: PuzzleGroup[],
        moves: number,
        hints: number,
        difficulty: Difficulty,
        frames: PuzzleFrame[] = [],
    ) {
        this.board = board
        this.difficulty = difficulty
        this.groups = groups
        this.frames = frames
        this.moves = moves
        this.hints = hints
        this.nextGroupId = groups.reduce((max, group) => Math.max(max, group.id), 0) + 1
        this.nextFrameId = frames.reduce((max, frame) => Math.max(max, frame.id), 0) + 1
        this.reindex()
    }

    static create(
        board: BoardGeometry,
        seed: number,
        difficulty: Difficulty = 'easy',
        scatterOrientation: ScatterOrientation = 'horizontal',
    ): JigsawEngine {
        return new JigsawEngine(
            board,
            createScatteredGroups(board, seed, difficulty !== 'easy', difficulty === 'hell', scatterOrientation),
            0,
            0,
            difficulty,
        )
    }

    /** 简单模式不启用旋转；普通/困难/地狱启用。 */
    get rotationEnabled(): boolean {
        return this.difficulty !== 'easy'
    }

    /** 只有地狱难度允许把拼图翻面（左右镜像）。 */
    get flipEnabled(): boolean {
        return this.difficulty === 'hell'
    }

    static restore(
        board: BoardGeometry,
        savedGroups: SavedGroup[],
        moves: number,
        hints: number,
        difficulty: Difficulty = 'easy',
        savedFrames: PuzzleFrame[] = [],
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
                return {
                    id: piece.id,
                    x: piece.x,
                    y: piece.y,
                    rotation: difficulty === 'easy' ? 0 : normalizeRotation(piece.rotation ?? 0),
                    flipped: difficulty === 'hell' ? piece.flipped === true : false,
                }
            })
            return { id: total + index, pieces, trayId: typeof saved.trayId === 'string' ? saved.trayId : undefined }
        })
        if (seen.size !== total || groups.length === 0) {
            throw new Error('存档没有覆盖全部拼块')
        }
        const frames: PuzzleFrame[] = []
        const seenFrames = new Set<number>()
        for (const raw of savedFrames ?? []) {
            if (
                !raw ||
                !Number.isInteger(raw.id) ||
                raw.id <= 0 ||
                seenFrames.has(raw.id) ||
                typeof raw.name !== 'string' ||
                raw.name.trim().length === 0 ||
                !Number.isFinite(raw.x) ||
                !Number.isFinite(raw.y) ||
                !Number.isFinite(raw.width) ||
                !Number.isFinite(raw.height) ||
                raw.width <= 0 ||
                raw.height <= 0
            ) {
                continue
            }
            seenFrames.add(raw.id)
            frames.push({
                id: raw.id,
                name: raw.name.trim().slice(0, 24),
                x: raw.x,
                y: raw.y,
                width: raw.width,
                height: raw.height,
            })
        }
        return new JigsawEngine(
            board,
            groups,
            Math.max(0, Math.floor(moves)),
            Math.max(0, Math.floor(hints)),
            difficulty,
            frames,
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

    /**
     * 整个吸附组绕“当前视觉包围盒中心”顺时针/逆时针旋转 90°。
     * 组内各块都增加相同角度、中心绕 pivot 旋转；拆开的单块也是一组，同样适用。
     * 只有普通/困难模式可旋转；不修改 moves（由场景按一次操作登记）。
     */
    rotateGroup(groupId: number, direction: 1 | -1): boolean {
        if (!this.rotationEnabled) {
            return false
        }
        const group = this.getGroup(groupId)
        if (!group) {
            return false
        }
        const bounds = this.getGroupBounds(group)
        const pivot = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
        const angle = direction > 0 ? 90 : 270
        for (const placed of group.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const gridCenter = pieceGridCenter(piece, this.board.cellW, this.board.cellH)
            const center = { x: gridCenter.x + placed.x, y: gridCenter.y + placed.y }
            const offset = rotateVector({ x: center.x - pivot.x, y: center.y - pivot.y }, angle)
            placed.x = pivot.x + offset.x - gridCenter.x
            placed.y = pivot.y + offset.y - gridCenter.y
            placed.rotation = normalizeRotation(placed.rotation + angle)
        }
        this.fitFramesToMembers()
        return true
    }

    /**
     * 整组左右镜像翻转：保持组视觉包围盒中心为竖轴，中心左右镜像；
     * 每块 rotation -> -rotation（模 360）、flipped 取反，y 不变。
     * 只有地狱难度可用；不修改 moves（由场景登记）。
     */
    flipGroup(groupId: number): boolean {
        if (!this.flipEnabled) {
            return false
        }
        const group = this.getGroup(groupId)
        if (!group) {
            return false
        }
        const bounds = this.getGroupBounds(group)
        const pivotX = bounds.x + bounds.width / 2
        for (const placed of group.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const gridCenter = pieceGridCenter(piece, this.board.cellW, this.board.cellH)
            const centerX = gridCenter.x + placed.x
            placed.x = 2 * pivotX - centerX - gridCenter.x
            placed.rotation = normalizeRotation(-placed.rotation)
            placed.flipped = !placed.flipped
        }
        this.fitFramesToMembers()
        return true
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
    planSnap(
        groupId: number,
        dragX: number,
        dragY: number,
        tolerance: number,
        allowedAnchorGroupIds?: Set<number>,
    ): SnapCandidate | null {
        const moving = this.getGroup(groupId)
        if (!moving || tolerance <= 0) {
            return null
        }
        const candidate =
            this.difficulty === 'hard' || this.difficulty === 'hell'
                ? this.planHardSnap(moving, dragX, dragY, tolerance, allowedAnchorGroupIds)
                : this.planEasySnap(moving, dragX, dragY, tolerance, allowedAnchorGroupIds)
        return candidate
    }

    /**
     * 画框吸附：保持当前旋转角度，按外框直边匹配对应画框边/角。
     * - 只有一条直边的边块：直边靠近对应画框边时，把整组平移使该边贴到框边；
     *   沿边方向保持拖动位置，只要求这段边仍落在画框范围内。
     * - 同时有横向和纵向直边的角块：两条直边同时靠近同一个画框角时，整组吸到该角。
     * - 不对齐“正确原始朝向/位置”，也不合并组；普通/困难的相邻吸附仍优先。
     * 以当前拖拽位移后的格子矩形近似外框直边；返回整组所需平移修正。
     */
    planFrameSnap(groupId: number, dragX: number, dragY: number, tolerance: number): FrameSnapCandidate | null {
        if (tolerance <= 0) {
            return null
        }
        const moving = this.getGroup(groupId)
        if (!moving) {
            return null
        }
        const { cellW, cellH } = this.board
        let best: FrameSnapCandidate | null = null
        let bestDistance = Number.POSITIVE_INFINITY
        for (const placed of moving.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const rotation = normalizeRotation(placed.rotation)
            const shifted = { ...placed, x: placed.x + dragX, y: placed.y + dragY }
            const rect = placedCellRect(piece, shifted, cellW, cellH)
            const edges = orientedEdges(piece, rotation, placed.flipped)
            const flatSides = EDGE_SIDES.filter((side) => edges[side] === 'flat')
            if (flatSides.length === 0) {
                continue
            }
            const horizontalFlats = flatSides.filter((side) => side === 'top' || side === 'bottom')
            const verticalFlats = flatSides.filter((side) => side === 'left' || side === 'right')
            if (horizontalFlats.length > 0 && verticalFlats.length > 0) {
                // 角块：两条直边要同时贴近同一个画框角，保持当前旋转方向。
                for (const horizontal of horizontalFlats) {
                    for (const vertical of verticalFlats) {
                        const targetX = vertical === 'left' ? 0 : this.board.width - rect.width
                        const targetY = horizontal === 'top' ? 0 : this.board.height - rect.height
                        const correctionX = targetX - rect.x
                        const correctionY = targetY - rect.y
                        const distance = Math.hypot(correctionX, correctionY)
                        if (distance <= tolerance && distance < bestDistance) {
                            best = { correctionX, correctionY, kind: 'corner' }
                            bestDistance = distance
                        }
                    }
                }
                continue
            }
            // 边块（或一列/一行拼图里相对的两条直边）：一次只认一条直边。
            const centerX = rect.x + rect.width / 2
            const centerY = rect.y + rect.height / 2
            for (const side of flatSides) {
                let correctionX = 0
                let correctionY = 0
                if (side === 'top') {
                    correctionY = -rect.y
                } else if (side === 'bottom') {
                    correctionY = this.board.height - (rect.y + rect.height)
                } else if (side === 'left') {
                    correctionX = -rect.x
                } else {
                    correctionX = this.board.width - (rect.x + rect.width)
                }
                const alongInside =
                    side === 'top' || side === 'bottom'
                        ? centerX >= 0 && centerX <= this.board.width
                        : centerY >= 0 && centerY <= this.board.height
                const distance = Math.abs(correctionX) + Math.abs(correctionY)
                if (alongInside && distance <= tolerance && distance < bestDistance) {
                    best = { correctionX, correctionY, kind: 'edge' }
                    bestDistance = distance
                }
            }
        }
        return best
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
            this.fitFramesToMembers()
            return { snapped: false, survivorId: groupId, absorbedIds: [], correctionX: 0, correctionY: 0 }
        }
        const anchor = this.getGroup(candidate.anchorGroupId)
        if (!anchor || anchor.id === groupId) {
            this.fitFramesToMembers()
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
        this.fitFramesToMembers()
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
            trayId: group.trayId,
        }
        this.nextGroupId += 1
        this.groups.push(newGroup)
        this.pieceToGroup.set(pieceId, newGroup.id)
        this.fitFramesToMembers()
        return { pieceId, sourceGroupId: group.id, newGroupId: newGroup.id }
    }

    /**
     * “整理”散落拼图：把当前待在待拼区（没有 trayId 且在世界边界右侧）的组，
     * 按 orientation 重排成紧凑的横排/竖排网格。只平移整组，保留组内布局、朝向与翻转；
     * 不改步数，不碰完成区和各分组托盘里的拼图。返回参与重排的组 id。
     */
    rearrangeScatterGroups(
        orientation: ScatterOrientation,
        boundary = getWorkspacePaneBoundaryX(this.board),
    ): number[] {
        const items = this.groups
            .filter((group) => !group.trayId)
            .map((group) => {
                const bounds = this.getGroupBounds(group)
                return {
                    group,
                    bounds,
                    centerX: bounds.x + bounds.width / 2,
                    centerY: bounds.y + bounds.height / 2,
                }
            })
            .filter((item) => item.bounds.x + item.bounds.width / 2 >= boundary)
        if (items.length === 0) {
            return []
        }
        items.sort((a, b) =>
            orientation === 'vertical'
                ? a.centerX - b.centerX || a.centerY - b.centerY
                : a.centerY - b.centerY || a.centerX - b.centerX,
        )
        const slots = getScatterArrangeSlots(
            this.board,
            items.map((item) => item.bounds),
            orientation,
        )
        for (const [index, item] of items.entries()) {
            const slot = slots[index]
            if (!slot) {
                continue
            }
            const dx = slot.x + slot.width / 2 - (item.bounds.x + item.bounds.width / 2)
            const dy = slot.y + slot.height / 2 - (item.bounds.y + item.bounds.height / 2)
            for (const piece of item.group.pieces) {
                piece.x += dx
                piece.y += dy
            }
        }
        this.fitFramesToMembers()
        return items.map((item) => item.group.id)
    }

    getFrame(frameId: number): PuzzleFrame | undefined {
        return this.frames.find((frame) => frame.id === frameId)
    }

    /** 按框选矩形圈住拼图中心创建命名分组；框会自动包住被选中的整个吸附组。 */
    createFrameFromRect(rect: Rect): PuzzleFrame | null {
        if (
            !Number.isFinite(rect.x) ||
            !Number.isFinite(rect.y) ||
            !Number.isFinite(rect.width) ||
            !Number.isFinite(rect.height) ||
            rect.width <= 0 ||
            rect.height <= 0
        ) {
            return null
        }
        const members = this.groups.filter((group) =>
            group.pieces.some((placed) => this.pieceCenterInRect(placed, rect)),
        )
        if (members.length === 0) {
            return null
        }
        let bounds = this.getGroupBounds(members[0]!)
        for (const group of members.slice(1)) {
            bounds = unionRects(bounds, this.getGroupBounds(group))
        }
        const padding = this.framePadding()
        const frame: PuzzleFrame = {
            id: this.nextFrameId,
            name: this.nextFrameName(),
            x: bounds.x - padding,
            y: bounds.y - padding,
            width: bounds.width + padding * 2,
            height: bounds.height + padding * 2,
        }
        this.nextFrameId += 1
        this.frames.push(frame)
        return frame
    }

    renameFrame(frameId: number, name: string): boolean {
        const frame = this.getFrame(frameId)
        const trimmed = name.trim().slice(0, 24)
        if (!frame || trimmed.length === 0) {
            return false
        }
        frame.name = trimmed
        return true
    }

    removeFrame(frameId: number): boolean {
        const index = this.frames.findIndex((frame) => frame.id === frameId)
        if (index < 0) {
            return false
        }
        this.frames.splice(index, 1)
        return true
    }

    getFrameMemberGroupIds(frameId: number): number[] {
        const frame = this.getFrame(frameId)
        if (!frame) {
            return []
        }
        return this.memberGroupIdsInRect(frame)
    }

    /** 保存开局时各成员相对位置不变，拖动分组标题栏移动整组。返回随之移动的拼图组 id。 */
    moveFrameWithMembers(frameId: number, dx: number, dy: number): number[] {
        const frame = this.getFrame(frameId)
        if (!frame || !Number.isFinite(dx) || !Number.isFinite(dy)) {
            return []
        }
        const memberIds = this.memberGroupIdsInRect(frame)
        frame.x += dx
        frame.y += dy
        for (const groupId of memberIds) {
            const group = this.getGroup(groupId)
            if (!group) {
                continue
            }
            for (const piece of group.pieces) {
                piece.x += dx
                piece.y += dy
            }
        }
        this.fitFramesToMembers()
        return memberIds
    }

    /** 分组框重新贴合当前成员范围：成员靠拢/减少时收紧空白，新成员拖入时扩大。没有成员的框保持原样。 */
    fitFramesToMembers(): boolean {
        let changed = false
        for (const frame of this.frames) {
            const memberIds = this.memberGroupIdsInRect(frame)
            if (memberIds.length === 0) {
                continue
            }
            const firstGroup = this.getGroup(memberIds[0]!)
            if (!firstGroup) {
                continue
            }
            let bounds = this.getGroupBounds(firstGroup)
            for (const groupId of memberIds.slice(1)) {
                const group = this.getGroup(groupId)
                if (group) {
                    bounds = unionRects(bounds, this.getGroupBounds(group))
                }
            }
            const padding = this.framePadding()
            const next: Rect = {
                x: bounds.x - padding,
                y: bounds.y - padding,
                width: bounds.width + padding * 2,
                height: bounds.height + padding * 2,
            }
            if (
                Math.abs(frame.x - next.x) > 0.01 ||
                Math.abs(frame.y - next.y) > 0.01 ||
                Math.abs(frame.width - next.width) > 0.01 ||
                Math.abs(frame.height - next.height) > 0.01
            ) {
                frame.x = next.x
                frame.y = next.y
                frame.width = next.width
                frame.height = next.height
                changed = true
            }
        }
        return changed
    }

    serializeFrames(): PuzzleFrame[] {
        return this.frames.map((frame) => ({ ...frame }))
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
        return this.spreadOverlappingGroupsInternal(null)
    }

    /**
     * 只处理某个命名分组框内部成员之间的重叠；框外拼图不参与检测，也不会被移出。
     * 没有命名分组、成员不足两个、或成员之间没有重叠时返回空数组。
     */
    spreadOverlappingGroupsInFrame(frameId: number): number[] {
        const frame = this.getFrame(frameId)
        if (!frame) {
            return []
        }
        const allowedGroupIds = new Set(this.memberGroupIdsInRect(frame))
        if (allowedGroupIds.size < 2) {
            return []
        }
        return this.spreadOverlappingGroupsInternal(allowedGroupIds)
    }

    /**
     * 自动模式下的局部整理：只检查本次移动过的组；有碰撞的组各自挪到最近空白位置。
     * 未重叠的移动组和所有静止组保持不动。返回实际挪动的组 id。
     */
    resolveMovedGroupsToNearestFree(
        movedGroupIds: number[],
        paneBoundaryX?: number,
        allowedGroupIds?: Set<number>,
    ): number[] {
        const relocated: number[] = []
        for (const groupId of movedGroupIds) {
            const group = this.getGroup(groupId)
            if (!group) {
                continue
            }
            const collides = this.groups.some(
                (other) =>
                    other.id !== groupId &&
                    (!allowedGroupIds || allowedGroupIds.has(other.id)) &&
                    this.groupsOverlapByCells(group, other),
            )
            if (!collides) {
                continue
            }
            if (this.relocateGroupToNearestFree(groupId, paneBoundaryX, allowedGroupIds)) {
                relocated.push(groupId)
            }
        }
        if (relocated.length > 0) {
            this.fitFramesToMembers()
        }
        return relocated
    }

    /**
     * 自动开关开启时的一次性全量整理：每个重叠簇沿用保留最大/最上层的规则，
     * 其余仍重叠的组各自移动到最近的空白位置。
     */
    resolveAllOverlapsToNearestFree(paneBoundaryX?: number, allowedGroupIds?: Set<number>): number[] {
        const toMoveIds = this.findOverlapMoveGroupIds(allowedGroupIds ?? null)
        if (toMoveIds.size === 0) {
            return []
        }
        const relocated: number[] = []
        for (const group of this.groups) {
            if (!toMoveIds.has(group.id)) {
                continue
            }
            const collides = this.groups.some(
                (other) =>
                    other.id !== group.id &&
                    (!allowedGroupIds || allowedGroupIds.has(other.id)) &&
                    this.groupsOverlapByCells(group, other),
            )
            if (!collides) {
                continue
            }
            if (this.relocateGroupToNearestFree(group.id, paneBoundaryX, allowedGroupIds)) {
                relocated.push(group.id)
            }
        }
        if (relocated.length > 0) {
            this.fitFramesToMembers()
        }
        return relocated
    }

    private findOverlapMoveGroupIds(allowedGroupIds: Set<number> | null): Set<number> {
        const adjacency = new Map<number, Set<number>>()
        for (const group of this.groups) {
            adjacency.set(group.id, new Set())
        }
        for (let i = 0; i < this.groups.length; i += 1) {
            const a = this.groups[i]
            if (!a || (allowedGroupIds && !allowedGroupIds.has(a.id))) {
                continue
            }
            for (let j = i + 1; j < this.groups.length; j += 1) {
                const b = this.groups[j]
                if (
                    !b ||
                    (allowedGroupIds && !allowedGroupIds.has(b.id)) ||
                    !this.groupsOverlapByCells(a, b)
                ) {
                    continue
                }
                adjacency.get(a.id)?.add(b.id)
                adjacency.get(b.id)?.add(a.id)
            }
        }

        const visited = new Set<number>()
        const toMoveIds = new Set<number>()
        for (const group of this.groups) {
            if (
                visited.has(group.id) ||
                (allowedGroupIds && !allowedGroupIds.has(group.id))
            ) {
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
        return toMoveIds
    }

    private spreadOverlappingGroupsInternal(allowedGroupIds: Set<number> | null): number[] {
        const { cellW, cellH } = this.board
        const toMoveIds = this.findOverlapMoveGroupIds(allowedGroupIds)
        if (toMoveIds.size === 0) {
            return []
        }

        const beforeMembers = new Map<number, Set<number>>()
        for (const frame of this.frames) {
            beforeMembers.set(frame.id, new Set(this.memberGroupIdsInRect(frame)))
        }
        const framedMoved: PuzzleGroup[] = []
        const shelfGroups: PuzzleGroup[] = []
        for (const group of this.groups) {
            if (!toMoveIds.has(group.id)) {
                continue
            }
            const inFrame = this.frames.some((frame) => beforeMembers.get(frame.id)?.has(group.id))
            if (inFrame) {
                framedMoved.push(group)
            } else {
                shelfGroups.push(group)
            }
        }

        const shortCell = Math.min(cellW, cellH)
        const gap = Math.max(12, shortCell * 0.12)
        const padding = this.framePadding()
        const movedIds: number[] = []
        const fallbackOwnerFrames = new Map<number, number[]>()

        // 同一个分组框（或同一组重叠的分组框）里被移出的拼图共享一个方形化块。
        // 按“所属分组框集合”精确分桶，保证每桶的成员都是这些框原本的成员。
        const buckets = new Map<string, { ownerFrameIds: number[]; groups: PuzzleGroup[] }>()
        for (const group of framedMoved) {
            const ownerFrameIds = this.frames
                .filter((frame) => beforeMembers.get(frame.id)?.has(group.id))
                .map((frame) => frame.id)
                .sort((a, b) => a - b)
            if (ownerFrameIds.length === 0) {
                shelfGroups.push(group)
                continue
            }
            const key = ownerFrameIds.join(',')
            const bucket = buckets.get(key)
            if (bucket) {
                bucket.groups.push(group)
            } else {
                buckets.set(key, { ownerFrameIds, groups: [group] })
            }
        }

        for (const bucket of buckets.values()) {
            const ownerFrames = bucket.ownerFrameIds
                .map((frameId) => this.getFrame(frameId))
                .filter((frame): frame is PuzzleFrame => frame !== undefined)
            if (ownerFrames.length === 0) {
                for (const group of bucket.groups) {
                    shelfGroups.push(group)
                }
                continue
            }
            const bucketGroupIds = new Set(bucket.groups.map((group) => group.id))
            const before = bucket.groups.map((group) => ({ group, bounds: this.getGroupBounds(group) }))
            const packed = packRectangles(
                before.map((item) => item.bounds),
                gap,
            )
            let anchor: Rect = {
                x: ownerFrames[0]!.x,
                y: ownerFrames[0]!.y,
                width: ownerFrames[0]!.width,
                height: ownerFrames[0]!.height,
            }
            for (const frame of ownerFrames.slice(1)) {
                anchor = unionRects(anchor, frame)
            }
            const blockWidth = packed.width
            const blockHeight = packed.height
            const obstacles = this.groups
                .filter((other) => !bucketGroupIds.has(other.id))
                .map((other) => this.getGroupBounds(other))
            const candidates: Array<{ x: number; y: number; inside: boolean }> = []

            // 先尝试把方形块放进原有分组框内部的空位：如果放得下，框不但不会变长，还会在收尾时收紧。
            let common: Rect = {
                x: ownerFrames[0]!.x,
                y: ownerFrames[0]!.y,
                width: ownerFrames[0]!.width,
                height: ownerFrames[0]!.height,
            }
            let hasCommon = true
            for (const frame of ownerFrames.slice(1)) {
                const intersection = intersectRects(common, frame)
                if (!intersection) {
                    hasCommon = false
                    break
                }
                common = intersection
            }
            if (hasCommon) {
                for (const inset of [padding, 0]) {
                    const inner: Rect = {
                        x: common.x + inset,
                        y: common.y + inset,
                        width: common.width - inset * 2,
                        height: common.height - inset * 2,
                    }
                    for (const origin of findFreeBlockOrigins(inner, blockWidth, blockHeight, obstacles, gap)) {
                        candidates.push({ x: origin.x, y: origin.y, inside: true })
                    }
                }
            }

            // 框内放不下时，再尝试分组框的右/下/左/上外侧；哪个合法且不吞并无关组就选哪个。
            candidates.push(
                { x: anchor.x + anchor.width + gap, y: anchor.y, inside: false },
                { x: anchor.x, y: anchor.y + anchor.height + gap, inside: false },
                { x: anchor.x - gap - blockWidth, y: anchor.y, inside: false },
                { x: anchor.x, y: anchor.y - gap - blockHeight, inside: false },
            )
            let placed = false
            let chosen: {
                items: MovingGroupPlacement[]
                expansions: Array<{ frame: PuzzleFrame; rect: Rect }>
            } | null = null
            let bestOutsideAspect = Number.POSITIVE_INFINITY
            let bestOutsideArea = Number.POSITIVE_INFINITY

            for (const target of candidates) {
                const newItems: MovingGroupPlacement[] = before.map((item, index) => {
                    const position = packed.positions[index] ?? { x: 0, y: 0 }
                    const dx = target.x + position.x - item.bounds.x
                    const dy = target.y + position.y - item.bounds.y
                    return {
                        group: item.group,
                        bounds: {
                            x: item.bounds.x + dx,
                            y: item.bounds.y + dy,
                            width: item.bounds.width,
                            height: item.bounds.height,
                        },
                        dx,
                        dy,
                    }
                })
                const blocked = this.groups.some(
                    (other) =>
                        !bucketGroupIds.has(other.id) &&
                        newItems.some((item) => rectsOverlap(item.bounds, this.getGroupBounds(other))),
                )
                if (blocked) {
                    continue
                }
                const expansions: Array<{ frame: PuzzleFrame; rect: Rect }> = []
                let valid = true
                if (!target.inside) {
                    for (const frame of ownerFrames) {
                        let expanded: Rect = {
                            x: frame.x,
                            y: frame.y,
                            width: frame.width,
                            height: frame.height,
                        }
                        for (const item of newItems) {
                            expanded = unionRects(expanded, expandRect(item.bounds, padding))
                        }
                        const beforeSet = beforeMembers.get(frame.id) ?? new Set<number>()
                        for (const otherId of this.memberGroupIdsInRect(expanded)) {
                            if (bucketGroupIds.has(otherId)) {
                                continue
                            }
                            if (!beforeSet.has(otherId)) {
                                valid = false
                                break
                            }
                        }
                        if (!valid) {
                            break
                        }
                        expansions.push({ frame, rect: expanded })
                    }
                    if (!valid) {
                        continue
                    }
                }
                for (const frame of this.frames) {
                    if (ownerFrames.includes(frame)) {
                        continue
                    }
                    for (const item of newItems) {
                        if (this.groupWouldHaveCenterInRect(item.group, item.dx, item.dy, frame)) {
                            valid = false
                            break
                        }
                    }
                    if (!valid) {
                        break
                    }
                }
                if (!valid) {
                    continue
                }

                if (target.inside) {
                    // 框内有空位：优先使用，不再扩框。
                    chosen = { items: newItems, expansions }
                    break
                }

                // 必须在框外扩时，比较四个方向得到的最终外框，优先选择最接近正方形的；
                // 长宽比相同时取面积更小的，避免只朝一个方向无限变长。
                let resultFrame: Rect | null = null
                for (const expansion of expansions) {
                    resultFrame = resultFrame ? unionRects(resultFrame, expansion.rect) : expansion.rect
                }
                if (!resultFrame) {
                    continue
                }
                const aspect = Math.max(resultFrame.width / resultFrame.height, resultFrame.height / resultFrame.width)
                const area = resultFrame.width * resultFrame.height
                const better =
                    aspect < bestOutsideAspect - 1e-6 ||
                    (Math.abs(aspect - bestOutsideAspect) <= 1e-6 && area < bestOutsideArea - 1e-6)
                if (better) {
                    bestOutsideAspect = aspect
                    bestOutsideArea = area
                    chosen = { items: newItems, expansions }
                }
            }

            if (chosen) {
                for (const item of chosen.items) {
                    for (const piece of item.group.pieces) {
                        piece.x += item.dx
                        piece.y += item.dy
                    }
                    movedIds.push(item.group.id)
                }
                for (const expansion of chosen.expansions) {
                    expansion.frame.x = expansion.rect.x
                    expansion.frame.y = expansion.rect.y
                    expansion.frame.width = expansion.rect.width
                    expansion.frame.height = expansion.rect.height
                }
                placed = true
            }
            if (!placed) {
                for (const item of before) {
                    shelfGroups.push(item.group)
                    fallbackOwnerFrames.set(item.group.id, bucket.ownerFrameIds)
                }
            }
        }

        if (shelfGroups.length > 0) {
            let maxRight = this.board.width
            let minTop = 0
            for (const group of this.groups) {
                const bounds = this.getGroupBounds(group)
                maxRight = Math.max(maxRight, bounds.x + bounds.width)
                minTop = Math.min(minTop, bounds.y)
            }
            for (const frame of this.frames) {
                maxRight = Math.max(maxRight, frame.x + frame.width)
                minTop = Math.min(minTop, frame.y)
            }
            const items = shelfGroups.map((group) => ({ group, bounds: this.getGroupBounds(group) }))
            const packed = packRectangles(
                items.map((item) => item.bounds),
                gap,
            )
            const startX = maxRight + gap * 2
            const startY = minTop
            items.forEach((item, index) => {
                const position = packed.positions[index] ?? { x: 0, y: 0 }
                const dx = startX + position.x - item.bounds.x
                const dy = startY + position.y - item.bounds.y
                for (const piece of item.group.pieces) {
                    piece.x += dx
                    piece.y += dy
                }
                movedIds.push(item.group.id)

                // 本地找不到不吞并其他组的空位时才走暂存区；仍要保留原来的组成员关系。
                const fallbackOwnerIds = fallbackOwnerFrames.get(item.group.id)
                if (fallbackOwnerIds) {
                    const newBounds = this.getGroupBounds(item.group)
                    for (const frameId of fallbackOwnerIds) {
                        const frame = this.getFrame(frameId)
                        if (!frame) {
                            continue
                        }
                        const expanded = unionRects(frame, expandRect(newBounds, padding))
                        frame.x = expanded.x
                        frame.y = expanded.y
                        frame.width = expanded.width
                        frame.height = expanded.height
                    }
                }
            })
        }
        this.fitFramesToMembers()
        return movedIds
    }

    private frameContainsGroup(frame: PuzzleFrame, group: PuzzleGroup): boolean {
        return !group.trayId && group.pieces.some((placed) => this.pieceCenterInRect(placed, frame))
    }

    /**
     * 把整个组移动到最近的、不与任何其他拼图视觉包围盒（含间距）相撞的位置。
     * 原本所属的分组框会自动扩到新位置；不会把组移进另一个原本不属于的分组框。
     */
    private relocateGroupToNearestFree(
        groupId: number,
        paneBoundaryX?: number,
        allowedGroupIds?: Set<number>,
    ): boolean {
        const group = this.getGroup(groupId)
        if (!group) {
            return false
        }
        const bounds = this.getGroupBounds(group)
        if (bounds.width <= 0 || bounds.height <= 0) {
            return false
        }
        const shortCell = Math.min(this.board.cellW, this.board.cellH)
        const gap = Math.max(12, shortCell * 0.12)
        const paneSide = paneBoundaryX === undefined
            ? null
            : bounds.x + bounds.width / 2 < paneBoundaryX
              ? 'left'
              : 'right'
        const padding = this.framePadding()
        const ownerFrames = group.trayId
            ? []
            : this.frames.filter((frame) => this.frameContainsGroup(frame, group))
        const beforeMembers = new Map<number, Set<number>>()
        for (const frame of ownerFrames) {
            beforeMembers.set(frame.id, new Set(this.memberGroupIdsInRect(frame)))
        }
        const otherFrames = group.trayId ? [] : this.frames.filter((frame) => !ownerFrames.includes(frame))
        const obstacles = this.groups
            .filter((other) => other.id !== groupId && (!allowedGroupIds || allowedGroupIds.has(other.id)))
            .map((other) => expandRect(this.getGroupBounds(other), gap))

        const isCollisionFree = (dx: number, dy: number): boolean => {
            const candidate: Rect = {
                x: bounds.x + dx,
                y: bounds.y + dy,
                width: bounds.width,
                height: bounds.height,
            }
            if (paneBoundaryX !== undefined) {
                if (paneSide === 'left' && candidate.x + candidate.width > paneBoundaryX + 0.01) {
                    return false
                }
                if (paneSide === 'right' && candidate.x < paneBoundaryX - 0.01) {
                    return false
                }
            }
            for (const obstacle of obstacles) {
                if (rectsOverlap(candidate, obstacle)) {
                    return false
                }
            }
            for (const frame of otherFrames) {
                if (this.groupWouldHaveCenterInRect(group, dx, dy, frame)) {
                    return false
                }
            }
            return true
        }

        const frameExpansions = (dx: number, dy: number): Array<{ frame: PuzzleFrame; rect: Rect }> | null => {
            const candidate: Rect = {
                x: bounds.x + dx,
                y: bounds.y + dy,
                width: bounds.width,
                height: bounds.height,
            }
            const expansions: Array<{ frame: PuzzleFrame; rect: Rect }> = []
            for (const frame of ownerFrames) {
                const expanded = unionRects(frame, expandRect(candidate, padding))
                const before = beforeMembers.get(frame.id) ?? new Set<number>()
                for (const otherId of this.memberGroupIdsInRect(expanded)) {
                    if (otherId !== groupId && !before.has(otherId)) {
                        return null
                    }
                }
                expansions.push({ frame, rect: expanded })
            }
            return expansions
        }

        const step = Math.max(4, shortCell * 0.125)
        const directionCount = 32
        const maxRings = 320
        for (let ring = 1; ring <= maxRings; ring += 1) {
            const radius = ring * step
            for (let direction = 0; direction < directionCount; direction += 1) {
                const angle = (Math.PI * 2 * direction) / directionCount
                const ux = Math.cos(angle)
                const uy = Math.sin(angle)
                if (!isCollisionFree(ux * radius, uy * radius)) {
                    continue
                }
                // 沿这条射线收窄到可放下的最近距离，避免步长产生明显多余位移。
                let low = radius - step
                let high = radius
                for (let iteration = 0; iteration < 4; iteration += 1) {
                    const mid = (low + high) / 2
                    if (isCollisionFree(ux * mid, uy * mid)) {
                        high = mid
                    } else {
                        low = mid
                    }
                }
                const dx = ux * high
                const dy = uy * high
                const expansions = frameExpansions(dx, dy)
                if (!expansions) {
                    continue
                }
                for (const piece of group.pieces) {
                    piece.x += dx
                    piece.y += dy
                }
                for (const expansion of expansions) {
                    expansion.frame.x = expansion.rect.x
                    expansion.frame.y = expansion.rect.y
                    expansion.frame.width = expansion.rect.width
                    expansion.frame.height = expansion.rect.height
                }
                return true
            }
        }
        return false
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
            const bounds = placedVisualBounds(piece, placed, this.board.cellW, this.board.cellH)
            minX = Math.min(minX, bounds.x)
            minY = Math.min(minY, bounds.y)
            maxX = Math.max(maxX, bounds.x + bounds.width)
            maxY = Math.max(maxY, bounds.y + bounds.height)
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
            const rectA = placedCellRect(pieceA, placedA, cellW, cellH)
            for (const placedB of b.pieces) {
                const pieceB = this.board.pieces[placedB.id]
                if (!pieceB) {
                    continue
                }
                const rectB = placedCellRect(pieceB, placedB, cellW, cellH)
                const overlapW = Math.min(rectA.x + rectA.width, rectB.x + rectB.width) - Math.max(rectA.x, rectB.x)
                if (overlapW <= epsilon) {
                    continue
                }
                const overlapH = Math.min(rectA.y + rectA.height, rectB.y + rectB.height) - Math.max(rectA.y, rectB.y)
                if (overlapH > epsilon) {
                    return true
                }
            }
        }
        return false
    }

    private framePadding(): number {
        return Math.max(10, Math.min(this.board.cellW, this.board.cellH) * 0.08)
    }

    private nextFrameName(): string {
        const names = new Set(this.frames.map((frame) => frame.name))
        let index = 1
        while (names.has(`分组 ${index}`)) {
            index += 1
        }
        return `分组 ${index}`
    }

    private groupWouldHaveCenterInRect(group: PuzzleGroup, dx: number, dy: number, rect: Rect): boolean {
        for (const placed of group.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const centerX = piece.col * this.board.cellW + placed.x + dx + this.board.cellW / 2
            const centerY = piece.row * this.board.cellH + placed.y + dy + this.board.cellH / 2
            if (
                centerX >= rect.x &&
                centerX <= rect.x + rect.width &&
                centerY >= rect.y &&
                centerY <= rect.y + rect.height
            ) {
                return true
            }
        }
        return false
    }

    private pieceCenterInRect(placed: PlacedPiece, rect: Rect): boolean {
        const piece = this.board.pieces[placed.id]
        if (!piece) {
            return false
        }
        const centerX = piece.col * this.board.cellW + placed.x + this.board.cellW / 2
        const centerY = piece.row * this.board.cellH + placed.y + this.board.cellH / 2
        return (
            centerX >= rect.x &&
            centerX <= rect.x + rect.width &&
            centerY >= rect.y &&
            centerY <= rect.y + rect.height
        )
    }

    /** 以吸附组为单位：只要有一块的中心在矩形内，整个组都算命中。 */
    private memberGroupIdsInRect(rect: Rect, excludeGroupId?: number): number[] {
        const result: number[] = []
        for (const group of this.groups) {
            if (group.id === excludeGroupId || group.trayId) {
                continue
            }
            if (group.pieces.some((placed) => this.pieceCenterInRect(placed, rect))) {
                result.push(group.id)
            }
        }
        return result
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
                const bounds = placedVisualBounds(piece, placed, this.board.cellW, this.board.cellH)
                minX = Math.min(minX, bounds.x)
                minY = Math.min(minY, bounds.y)
                maxX = Math.max(maxX, bounds.x + bounds.width)
                maxY = Math.max(maxY, bounds.y + bounds.height)
            }
        }
        for (const frame of this.frames) {
            minX = Math.min(minX, frame.x)
            minY = Math.min(minY, frame.y)
            maxX = Math.max(maxX, frame.x + frame.width)
            maxY = Math.max(maxY, frame.y + frame.height)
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
            pieces: group.pieces.map((piece) => ({ id: piece.id, x: piece.x, y: piece.y, rotation: piece.rotation, flipped: piece.flipped })),
            trayId: group.trayId,
        }))
    }

    private planEasySnap(
        moving: PuzzleGroup,
        dragX: number,
        dragY: number,
        tolerance: number,
        allowedAnchorGroupIds?: Set<number>,
    ): SnapCandidate | null {
        let best: SnapCandidate | null = null
        let bestDistance = Number.POSITIVE_INFINITY
        const { cellW, cellH } = this.board
        for (const placed of moving.pieces) {
            const piece = this.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const rotation = normalizeRotation(placed.rotation)
            const gridCenter = pieceGridCenter(piece, cellW, cellH)
            for (const neighborId of this.neighborsOf(placed.id)) {
                const neighborGroup = this.getGroupForPiece(neighborId)
                if (
                    !neighborGroup ||
                    neighborGroup.id === moving.id ||
                    (allowedAnchorGroupIds && !allowedAnchorGroupIds.has(neighborGroup.id))
                ) {
                    continue
                }
                const neighbor = neighborGroup.pieces.find((item) => item.id === neighborId)
                const neighborPiece = this.board.pieces[neighborId]
                if (!neighbor || !neighborPiece) {
                    continue
                }
                // 正确相邻的拼块只有当前朝向一致时才可能咬合；都转正才能完成。
                if (normalizeRotation(neighbor.rotation) !== rotation) {
                    continue
                }
                const neighborGridCenter = pieceGridCenter(neighborPiece, cellW, cellH)
                const relative = rotateVector(
                    { x: neighborGridCenter.x - gridCenter.x, y: neighborGridCenter.y - gridCenter.y },
                    rotation,
                )
                const neighborCenter = {
                    x: neighborGridCenter.x + neighbor.x,
                    y: neighborGridCenter.y + neighbor.y,
                }
                const targetTranslationX = neighborCenter.x - relative.x - gridCenter.x
                const targetTranslationY = neighborCenter.y - relative.y - gridCenter.y
                const correctionX = targetTranslationX - (placed.x + dragX)
                const correctionY = targetTranslationY - (placed.y + dragY)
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
        allowedAnchorGroupIds?: Set<number>,
    ): SnapCandidate | null {
        const { cellW, cellH } = this.board
        let best: SnapCandidate | null = null
        let bestDistance = Number.POSITIVE_INFINITY

        for (const anchorGroup of this.groups) {
            if (
                anchorGroup.id === moving.id ||
                (allowedAnchorGroupIds && !allowedAnchorGroupIds.has(anchorGroup.id))
            ) {
                continue
            }
            for (const movingPiece of moving.pieces) {
                const pieceA = this.board.pieces[movingPiece.id]
                if (!pieceA) {
                    continue
                }
                const rotationA = normalizeRotation(movingPiece.rotation)
                const gridCenterA = pieceGridCenter(pieceA, cellW, cellH)
                const edgesA = orientedEdges(pieceA, rotationA, movingPiece.flipped)
                const sizeA = orientedCellSize(rotationA, cellW, cellH)
                for (const anchorPiece of anchorGroup.pieces) {
                    const pieceB = this.board.pieces[anchorPiece.id]
                    if (!pieceB) {
                        continue
                    }
                    const rotationB = normalizeRotation(anchorPiece.rotation)
                    const gridCenterB = pieceGridCenter(pieceB, cellW, cellH)
                    const centerB = { x: gridCenterB.x + anchorPiece.x, y: gridCenterB.y + anchorPiece.y }
                    const edgesB = orientedEdges(pieceB, rotationB, anchorPiece.flipped)
                    const sizeB = orientedCellSize(rotationB, cellW, cellH)
                    for (const sideA of EDGE_SIDES) {
                        const sideB = oppositeSide(sideA)
                        if (!edgesFit(edgesA[sideA], edgesB[sideB])) {
                            continue
                        }
                        let targetCenterX = centerB.x
                        let targetCenterY = centerB.y
                        if (sideA === 'right') {
                            targetCenterX -= (sizeA.width + sizeB.width) / 2
                        } else if (sideA === 'left') {
                            targetCenterX += (sizeA.width + sizeB.width) / 2
                        } else if (sideA === 'bottom') {
                            targetCenterY -= (sizeA.height + sizeB.height) / 2
                        } else {
                            targetCenterY += (sizeA.height + sizeB.height) / 2
                        }
                        const targetTranslationX = targetCenterX - gridCenterA.x
                        const targetTranslationY = targetCenterY - gridCenterA.y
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
     * 困难模式合并前的轻量防冲突检查：以旋转后的格心/朝向判断；拼格不能重叠，
     * 其他接触面不能凸耳撞凸耳或平边。
     */
    private canPlace(moving: PuzzleGroup, shiftX: number, shiftY: number): boolean {
        const { cellW, cellH } = this.board
        const epsilon = Math.min(cellW, cellH) * 0.008
        const stationary: Array<{
            rect: Rect
            edges: ReturnType<typeof orientedEdges>
        }> = []
        for (const group of this.groups) {
            if (group.id === moving.id) {
                continue
            }
            for (const placed of group.pieces) {
                const piece = this.board.pieces[placed.id]
                if (!piece) {
                    continue
                }
                stationary.push({
                    rect: placedCellRect(piece, placed, cellW, cellH),
                    edges: orientedEdges(piece, normalizeRotation(placed.rotation), placed.flipped),
                })
            }
        }
        for (const placed of moving.pieces) {
            const pieceA = this.board.pieces[placed.id]
            if (!pieceA) {
                continue
            }
            const shifted: PlacedPiece = { ...placed, x: placed.x + shiftX, y: placed.y + shiftY }
            const rectA = placedCellRect(pieceA, shifted, cellW, cellH)
            const edgesA = orientedEdges(pieceA, normalizeRotation(shifted.rotation), shifted.flipped)
            for (const other of stationary) {
                const overlapW = Math.min(rectA.x + rectA.width, other.rect.x + other.rect.width) - Math.max(rectA.x, other.rect.x)
                const overlapH = Math.min(rectA.y + rectA.height, other.rect.y + other.rect.height) - Math.max(rectA.y, other.rect.y)
                if (overlapW > epsilon && overlapH > epsilon) {
                    return false
                }
                if (overlapH > epsilon) {
                    if (Math.abs(rectA.x + rectA.width - other.rect.x) <= epsilon &&
                        edgesClash(edgesA.right, other.edges.left)) {
                        return false
                    }
                    if (Math.abs(other.rect.x + other.rect.width - rectA.x) <= epsilon &&
                        edgesClash(edgesA.left, other.edges.right)) {
                        return false
                    }
                }
                if (overlapW > epsilon) {
                    if (Math.abs(rectA.y + rectA.height - other.rect.y) <= epsilon &&
                        edgesClash(edgesA.bottom, other.edges.top)) {
                        return false
                    }
                    if (Math.abs(other.rect.y + other.rect.height - rectA.y) <= epsilon &&
                        edgesClash(edgesA.top, other.edges.bottom)) {
                        return false
                    }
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
                normalizeRotation(piece.rotation) === 0 &&
                piece.flipped !== true &&
                Math.abs(piece.x - first.x) < CORRECT_EPSILON &&
                Math.abs(piece.y - first.y) < CORRECT_EPSILON,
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

function edgesFit(a: EdgePolarity, b: EdgePolarity): boolean {
    return (a === 'tab' && b === 'blank') || (a === 'blank' && b === 'tab')
}

function edgesClash(a: EdgePolarity, b: EdgePolarity): boolean {
    return (a === 'tab' && b !== 'blank') || (b === 'tab' && a !== 'blank')
}

function unionRects(a: Rect, b: Rect): Rect {
    const x = Math.min(a.x, b.x)
    const y = Math.min(a.y, b.y)
    return {
        x,
        y,
        width: Math.max(a.x + a.width, b.x + b.width) - x,
        height: Math.max(a.y + a.height, b.y + b.height) - y,
    }
}

function expandRect(rect: Rect, padding: number): Rect {
    return {
        x: rect.x - padding,
        y: rect.y - padding,
        width: rect.width + padding * 2,
        height: rect.height + padding * 2,
    }
}

function rectsOverlap(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

function intersectRects(a: Rect, b: Rect): Rect | null {
    const x = Math.max(a.x, b.x)
    const y = Math.max(a.y, b.y)
    const right = Math.min(a.x + a.width, b.x + b.width)
    const bottom = Math.min(a.y + a.height, b.y + b.height)
    if (right <= x || bottom <= y) {
        return null
    }
    return { x, y, width: right - x, height: bottom - y }
}

/**
 * 在一个矩形区域内找可以放下 blockWidth×blockHeight 方形块、且避开障碍物的左上角位置。
 * 可行位置只需考察区域边界和障碍物右侧/下侧（整体向左上滑动即可证明），不依赖画布缩放。
 */
function findFreeBlockOrigins(
    inner: Rect,
    blockWidth: number,
    blockHeight: number,
    obstacles: Rect[],
    gap: number,
): Array<{ x: number; y: number }> {
    const epsilon = 0.01
    if (
        blockWidth <= 0 ||
        blockHeight <= 0 ||
        inner.width + epsilon < blockWidth ||
        inner.height + epsilon < blockHeight
    ) {
        return []
    }
    const expanded = obstacles.map((rect) => expandRect(rect, gap))
    const xs = new Set<number>([inner.x, inner.x + inner.width - blockWidth])
    const ys = new Set<number>([inner.y, inner.y + inner.height - blockHeight])
    for (const obstacle of expanded) {
        const right = obstacle.x + obstacle.width
        const bottom = obstacle.y + obstacle.height
        if (right >= inner.x - epsilon && right <= inner.x + inner.width - blockWidth + epsilon) {
            xs.add(right)
        }
        if (bottom >= inner.y - epsilon && bottom <= inner.y + inner.height - blockHeight + epsilon) {
            ys.add(bottom)
        }
    }
    const sortedX = [...xs].sort((a, b) => a - b)
    const sortedY = [...ys].sort((a, b) => a - b)
    const origins: Array<{ x: number; y: number }> = []
    for (const y of sortedY) {
        for (const x of sortedX) {
            if (
                x + blockWidth > inner.x + inner.width + epsilon ||
                y + blockHeight > inner.y + inner.height + epsilon
            ) {
                continue
            }
            const candidate: Rect = { x, y, width: blockWidth, height: blockHeight }
            if (expanded.some((obstacle) => rectsOverlap(candidate, obstacle))) {
                continue
            }
            origins.push({ x, y })
            if (origins.length >= 24) {
                return origins
            }
        }
    }
    return origins
}
