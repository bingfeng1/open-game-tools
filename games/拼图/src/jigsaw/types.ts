export interface Point {
    x: number
    y: number
}

export interface Rect {
    x: number
    y: number
    width: number
    height: number
}

export interface CubicCurve {
    p0: Point
    c1: Point
    c2: Point
    p3: Point
}

export type Difficulty = 'easy' | 'normal' | 'hard' | 'hell'

export type Rotation = 0 | 90 | 180 | 270

export type PaneId = string

/** 待拼区吸附的排列方向：左下为横排宽扁网格，右侧为竖排（同一网格转置）。 */
export type ScatterOrientation = 'horizontal' | 'vertical'

/** 待拼区所在位置：左下角（默认）或右侧（与分组区域互换）。 */
export type ScatterSide = 'bottom' | 'right'

export interface PaneView {
    /** 该栏可见的世界坐标矩形 */
    viewport: Rect
    /** 该栏在画布容器中的屏幕矩形（与 Konva Stage 坐标一致） */
    screen: Rect
}

export interface PaneViewports {
    panes: Record<PaneId, PaneView>
    active: PaneId
}
export type EdgeSide = 'top' | 'right' | 'bottom' | 'left'
export type EdgePolarity = 'flat' | 'tab' | 'blank'

export interface PieceGeometry {
    id: number
    row: number
    col: number
    pathData: string
    bbox: Rect
    /** 每条边的轮廓类型：tab 向外凸出，blank 向内凹入，flat 是画框外沿。 */
    edges: Record<EdgeSide, EdgePolarity>
}

export interface BoardGeometry {
    cols: number
    rows: number
    width: number
    height: number
    cellW: number
    cellH: number
    pieces: PieceGeometry[]
}

export interface PuzzleGroup {
    id: number
    /**
     * 每块拼图的世界平移量。简单模式下同组成员相同；
     * 困难模式允许错误咬合，成员可以有各自的位置。
     */
    pieces: PlacedPiece[]
    /** 归属的下方分组托盘 id；没有则由左右世界边界决定。 */
    trayId?: string
}

export interface PlacedPiece {
    id: number
    x: number
    y: number
    rotation: Rotation
    /** 是否处于镜像反面（只在地狱难度启用）。 */
    flipped: boolean
}

export interface SnapCandidate {
    anchorGroupId: number
    correctionX: number
    correctionY: number
}

export interface DropOutcome {
    snapped: boolean
    survivorId: number
    absorbedIds: number[]
    correctionX: number
    correctionY: number
}

export interface DetachOutcome {
    pieceId: number
    sourceGroupId: number
    newGroupId: number
}

export interface SavedPiecePlacement {
    id: number
    x: number
    y: number
    /** v5 起保存；旧 v4 及以下没有该字段时按 0 迁移。 */
    rotation?: Rotation
    /** 地狱难度的镜像反面；旧记录或非地狱难度按 false 处理。 */
    flipped?: boolean
}

export interface SavedGroup {
    pieces: SavedPiecePlacement[]
    trayId?: string
}

export interface EngineSnapshot {
    total: number
    groupCount: number
    connected: number
    progress: number
    complete: boolean
    moves: number
    hints: number
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'unavailable'

export interface CompletionResult {
    elapsedMs: number
    moves: number
    hints: number
    total: number
    cols: number
    rows: number
}

export interface MinimapPieceRect extends Rect {
    id: number
}

export interface PuzzleFrame {
    id: number
    name: string
    x: number
    y: number
    width: number
    height: number
}

export interface MinimapGeometry {
    bounds: Rect
    board: Rect
    pieces: MinimapPieceRect[]
    frames: PuzzleFrame[]
}
