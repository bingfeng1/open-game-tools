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

export interface PieceGeometry {
    id: number
    row: number
    col: number
    pathData: string
    bbox: Rect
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
    pieceIds: number[]
    /** 相对正确拼图位置的统一偏移量，单位是工作图像素。 */
    x: number
    y: number
}

export interface SavedGroup {
    pieceIds: number[]
    dx: number
    dy: number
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
