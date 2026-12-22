import type { BoardGeometry, CubicCurve, PieceGeometry, Point, Rect } from './types'
import { createRng } from './random'

export interface BoardOptions {
    seed: number
    cols: number
    rows: number
    width: number
    height: number
}

/**
 * 一条半边的轮廓模板。t 是沿边方向的位置，out 是朝法线方向的凸出量（0..1）。
 * 从基线出发，经过细颈、鼓起的圆头，再镜像返回基线，形成传统拼图凸耳。
 */
const EDGE_TEMPLATE: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [0.365, 0],
    [0.385, 0.26],
    [0.345, 0.56],
    [0.365, 0.85],
    [0.43, 0.98],
    [0.5, 1],
    [0.57, 0.98],
    [0.635, 0.85],
    [0.655, 0.56],
    [0.615, 0.26],
    [0.635, 0],
    [1, 0],
]

/**
 * 生成整局拼图轮廓。每条内部接缝只生成一次；左右/上下相邻的拼块反向读取同一条曲线。
 */
export function createBoardGeometry(options: BoardOptions): BoardGeometry {
    const { seed, cols, rows, width, height } = options
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) {
        throw new Error('拼图行列无效')
    }
    if (!(width > 0) || !(height > 0)) {
        throw new Error('图片尺寸无效')
    }

    const cellW = width / cols
    const cellH = height / rows
    const rng = createRng(seed)

    // hSeams[r][c] 是第 r 条内部横向接缝（位于 r 行上方），从左到右。
    const hSeams: CubicCurve[][][] = []
    for (let row = 1; row < rows; row += 1) {
        const line: CubicCurve[][] = []
        for (let col = 0; col < cols; col += 1) {
            line.push(
                buildInteriorEdge(
                    { x: col * cellW, y: row * cellH },
                    { x: (col + 1) * cellW, y: row * cellH },
                    Math.min(cellW, cellH),
                    rng,
                ),
            )
        }
        hSeams.push(line)
    }

    // vSeams[r][c] 是第 c 条内部纵向接缝（位于 c 列左侧），从上到下。
    const vSeams: CubicCurve[][][] = []
    for (let row = 0; row < rows; row += 1) {
        const line: CubicCurve[][] = []
        for (let col = 1; col < cols; col += 1) {
            line.push(
                buildInteriorEdge(
                    { x: col * cellW, y: row * cellH },
                    { x: col * cellW, y: (row + 1) * cellH },
                    Math.min(cellW, cellH),
                    rng,
                ),
            )
        }
        vSeams.push(line)
    }

    const pieces: PieceGeometry[] = []
    for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
            pieces.push(buildPiece(row, col, cellW, cellH, cols, rows, hSeams, vSeams))
        }
    }

    return { cols, rows, width, height, cellW, cellH, pieces }
}

function buildInteriorEdge(start: Point, end: Point, shortCell: number, rng: () => number): CubicCurve[] {
    const dx = end.x - start.x
    const dy = end.y - start.y
    const length = Math.hypot(dx, dy)
    const ux = dx / length
    const uy = dy / length
    // 沿边方向左侧的法线：横边向上，竖边向右。
    const nx = uy
    const ny = -ux

    const sign = rng() < 0.5 ? -1 : 1
    const widthScale = 0.86 + rng() * 0.24
    const shift = (rng() - 0.5) * 0.032
    const depth = (0.205 + rng() * 0.06) * shortCell

    const points = EDGE_TEMPLATE.map(([t, out]) => {
        let along = t
        let bump = 0
        if (out > 0) {
            along = 0.5 + shift + (t - 0.5) * widthScale
            bump = out * depth * sign
        }
        return {
            x: start.x + ux * along * length + nx * bump,
            y: start.y + uy * along * length + ny * bump,
        }
    })

    return smoothThrough(points)
}

/** 均匀 Catmull-Rom 样条穿过模板锚点，转换成首尾相接的三次贝塞尔段。 */
function smoothThrough(points: Point[]): CubicCurve[] {
    const curves: CubicCurve[] = []
    for (let index = 0; index < points.length - 1; index += 1) {
        const p0 = points[Math.max(0, index - 1)]
        const p1 = points[index]
        const p2 = points[index + 1]
        const p3 = points[Math.min(points.length - 1, index + 2)]
        curves.push({
            p0: p1,
            c1: {
                x: p1.x + (p2.x - p0.x) / 6,
                y: p1.y + (p2.y - p0.y) / 6,
            },
            c2: {
                x: p2.x - (p3.x - p1.x) / 6,
                y: p2.y - (p3.y - p1.y) / 6,
            },
            p3: p2,
        })
    }
    return curves
}

function reverseCurves(curves: CubicCurve[]): CubicCurve[] {
    return curves
        .slice()
        .reverse()
        .map((curve) => ({
            p0: curve.p3,
            c1: curve.c2,
            c2: curve.c1,
            p3: curve.p0,
        }))
}

function straightCurve(start: Point, end: Point): CubicCurve[] {
    return [
        {
            p0: start,
            c1: { x: start.x + (end.x - start.x) / 3, y: start.y + (end.y - start.y) / 3 },
            c2: { x: start.x + ((end.x - start.x) * 2) / 3, y: start.y + ((end.y - start.y) * 2) / 3 },
            p3: end,
        },
    ]
}

function buildPiece(
    row: number,
    col: number,
    cellW: number,
    cellH: number,
    cols: number,
    rows: number,
    hSeams: CubicCurve[][][],
    vSeams: CubicCurve[][][],
): PieceGeometry {
    const left = col * cellW
    const top = row * cellH
    const right = left + cellW
    const bottom = top + cellH
    const topLeft: Point = { x: left, y: top }
    const topRight: Point = { x: right, y: top }
    const bottomRight: Point = { x: right, y: bottom }
    const bottomLeft: Point = { x: left, y: bottom }

    const edges: CubicCurve[][] = []
    // 顺时针：上 → 右 → 下 → 左。
    edges.push(row === 0 ? straightCurve(topLeft, topRight) : hSeams[row - 1][col])
    edges.push(col === cols - 1 ? straightCurve(topRight, bottomRight) : vSeams[row][col])
    edges.push(row === rows - 1 ? straightCurve(bottomRight, bottomLeft) : reverseCurves(hSeams[row][col]))
    edges.push(col === 0 ? straightCurve(bottomLeft, topLeft) : reverseCurves(vSeams[row][col - 1]))

    let pathData = `M ${formatNumber(topLeft.x)} ${formatNumber(topLeft.y)}`
    let bbox: Rect = { x: left, y: top, width: 0, height: 0 }
    for (const edge of edges) {
        for (const curve of edge) {
            pathData += ` C ${formatNumber(curve.c1.x)} ${formatNumber(curve.c1.y)} ${formatNumber(curve.c2.x)} ${formatNumber(curve.c2.y)} ${formatNumber(curve.p3.x)} ${formatNumber(curve.p3.y)}`
            bbox = includeCurveInSamples(bbox, curve)
        }
    }
    pathData += ' Z'

    return {
        id: row * cols + col,
        row,
        col,
        pathData,
        bbox,
    }
}

function formatNumber(value: number): string {
    return value.toFixed(2)
}

function includeCurveInSamples(bbox: Rect, curve: CubicCurve): Rect {
    let minX = Math.min(bbox.x, curve.p0.x, curve.p3.x)
    let minY = Math.min(bbox.y, curve.p0.y, curve.p3.y)
    let maxX = Math.max(bbox.x + bbox.width, curve.p0.x, curve.p3.x)
    let maxY = Math.max(bbox.y + bbox.height, curve.p0.y, curve.p3.y)

    for (let step = 1; step < 12; step += 1) {
        const t = step / 12
        const inverse = 1 - t
        const x =
            inverse * inverse * inverse * curve.p0.x +
            3 * inverse * inverse * t * curve.c1.x +
            3 * inverse * t * t * curve.c2.x +
            t * t * t * curve.p3.x
        const y =
            inverse * inverse * inverse * curve.p0.y +
            3 * inverse * inverse * t * curve.c1.y +
            3 * inverse * t * t * curve.c2.y +
            t * t * t * curve.p3.y
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
    }

    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}
