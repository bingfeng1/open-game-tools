import type { EdgePolarity, EdgeSide, PieceGeometry, PlacedPiece, Point, Rect, Rotation } from './types'

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270]
export const EDGE_SIDES: readonly EdgeSide[] = ['top', 'right', 'bottom', 'left']

export function isRotation(value: unknown): value is Rotation {
    return value === 0 || value === 90 || value === 180 || value === 270
}

export function normalizeRotation(value: number): Rotation {
    const quantized = Math.round(value / 90) * 90
    return (((quantized % 360) + 360) % 360) as Rotation
}

/** 顺时针旋转（屏幕坐标 y 向下时，+90 把上边转到右边）。 */
export function rotateVector(vector: Point, rotation: Rotation): Point {
    switch (rotation) {
        case 90:
            return { x: -vector.y, y: vector.x }
        case 180:
            return { x: -vector.x, y: -vector.y }
        case 270:
            return { x: vector.y, y: -vector.x }
        default:
            return { x: vector.x, y: vector.y }
    }
}

export function rotatePointAround(point: Point, pivot: Point, rotation: Rotation): Point {
    const rotated = rotateVector({ x: point.x - pivot.x, y: point.y - pivot.y }, rotation)
    return { x: pivot.x + rotated.x, y: pivot.y + rotated.y }
}

export function rotateRectAround(rect: Rect, pivot: Point, rotation: Rotation): Rect {
    if (rotation === 0) {
        return { ...rect }
    }
    const corners = [
        { x: rect.x, y: rect.y },
        { x: rect.x + rect.width, y: rect.y },
        { x: rect.x + rect.width, y: rect.y + rect.height },
        { x: rect.x, y: rect.y + rect.height },
    ].map((corner) => rotatePointAround(corner, pivot, rotation))
    const xs = corners.map((corner) => corner.x)
    const ys = corners.map((corner) => corner.y)
    const minX = Math.min(...xs)
    const minY = Math.min(...ys)
    return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY }
}

/** 原图方向的边在顺时针旋转后落到哪个世界方向。 */
export function rotateSide(side: EdgeSide, rotation: Rotation): EdgeSide {
    return EDGE_SIDES[(EDGE_SIDES.indexOf(side) + rotation / 90) % EDGE_SIDES.length]!
}

export function oppositeSide(side: EdgeSide): EdgeSide {
    return ({ top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const)[side]
}

/** 左右镜像（翻面）对边方向的作用：上/下不变，左/右互换。 */
export function mirrorSide(side: EdgeSide): EdgeSide {
    return side === 'left' ? 'right' : side === 'right' ? 'left' : side
}

export function orientedEdges(
    piece: PieceGeometry,
    rotation: Rotation,
    flipped = false,
): Record<EdgeSide, EdgePolarity> {
    const result = {} as Record<EdgeSide, EdgePolarity>
    for (const side of EDGE_SIDES) {
        result[rotateSide(flipped ? mirrorSide(side) : side, rotation)] = piece.edges[side]
    }
    return result
}

export function pieceGridCenter(piece: PieceGeometry, cellW: number, cellH: number): Point {
    return { x: (piece.col + 0.5) * cellW, y: (piece.row + 0.5) * cellH }
}

export function placedCenter(piece: PieceGeometry, placed: PlacedPiece, cellW: number, cellH: number): Point {
    const gridCenter = pieceGridCenter(piece, cellW, cellH)
    return { x: gridCenter.x + placed.x, y: gridCenter.y + placed.y }
}

/** 拼块完整视觉包围盒（含凸耳）经过旋转后的世界 AABB。 */
export function placedVisualBounds(piece: PieceGeometry, placed: PlacedPiece, cellW: number, cellH: number): Rect {
    const gridCenter = pieceGridCenter(piece, cellW, cellH)
    const source = placed.flipped
        ? {
              x: 2 * gridCenter.x - (piece.bbox.x + piece.bbox.width),
              y: piece.bbox.y,
              width: piece.bbox.width,
              height: piece.bbox.height,
          }
        : piece.bbox
    const rotated = rotateRectAround(source, gridCenter, normalizeRotation(placed.rotation))
    return { x: rotated.x + placed.x, y: rotated.y + placed.y, width: rotated.width, height: rotated.height }
}

/** 拼块占用的原始单元格矩形经过旋转后的世界 AABB。 */
export function placedCellRect(piece: PieceGeometry, placed: PlacedPiece, cellW: number, cellH: number): Rect {
    const gridCenter = pieceGridCenter(piece, cellW, cellH)
    const cell: Rect = { x: piece.col * cellW, y: piece.row * cellH, width: cellW, height: cellH }
    const rotated = rotateRectAround(cell, gridCenter, normalizeRotation(placed.rotation))
    return { x: rotated.x + placed.x, y: rotated.y + placed.y, width: rotated.width, height: rotated.height }
}

export function orientedCellSize(rotation: Rotation, cellW: number, cellH: number): { width: number; height: number } {
    return rotation === 90 || rotation === 270
        ? { width: cellH, height: cellW }
        : { width: cellW, height: cellH }
}

/**
 * 把“原图坐标系中的路径 + 平移 x/y + 绕本块格心旋转”换算成 Konva.Path 的
 * x / y / rotation 属性。Konva 绕节点原点旋转，所以原点位置需要把格心的
 * 旋转补偿减掉；rotation=0 时就是原来的 x、y。
 */
export function placedShapeTransform(
    piece: PieceGeometry,
    placed: PlacedPiece,
    cellW: number,
    cellH: number,
): { x: number; y: number; rotation: Rotation; scaleX: 1 | -1 } {
    const rotation = normalizeRotation(placed.rotation)
    const flipped = placed.flipped === true
    const gridCenter = pieceGridCenter(piece, cellW, cellH)
    const localOrigin = flipped ? { x: -gridCenter.x, y: gridCenter.y } : gridCenter
    const rotatedGridCenter = rotateVector(localOrigin, rotation)
    return {
        x: gridCenter.x + placed.x - rotatedGridCenter.x,
        y: gridCenter.y + placed.y - rotatedGridCenter.y,
        rotation,
        scaleX: flipped ? -1 : 1,
    }
}


export type EdgeMarkKind = 'edge' | 'corner' | null

/** 外框边块标记：同时有横向与纵向直边的是角块，只有直边的是边块，内部块不标记。 */
export function edgeMarkKind(piece: PieceGeometry): EdgeMarkKind {
    const flatSides = EDGE_SIDES.filter((side) => piece.edges[side] === 'flat')
    if (flatSides.length === 0) {
        return null
    }
    const hasFlatTopBottom = flatSides.includes('top') || flatSides.includes('bottom')
    const hasFlatLeftRight = flatSides.includes('left') || flatSides.includes('right')
    return hasFlatTopBottom && hasFlatLeftRight ? 'corner' : 'edge'
}
