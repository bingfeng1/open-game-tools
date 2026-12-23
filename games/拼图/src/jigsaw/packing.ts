export interface PackItem {
    width: number
    height: number
}

export interface PackPosition {
    x: number
    y: number
}

export interface PackResult {
    /** 与输入 items 同序的左上角坐标；整体包围盒从 (0, 0) 开始。 */
    positions: PackPosition[]
    width: number
    height: number
}

interface Shelf {
    y: number
    height: number
    usedWidth: number
}

/**
 * 把一组矩形尽量紧凑地排成接近正方形的块。
 *
 * 包含矩形、任意宽高比的二维装箱精确求解是 NP-hard，而且最多可能有数百个
 * 拼图组；这里采用确定性的多候选搜索：改变目标行宽和排序方式，用带高度
 * 适配的 First-Fit Decreasing Height 贪心装箱，再按“包围盒长宽比 + 填充率”
 * 选最小得分的方案。所有位置均保留 gap 间距，结果可复现。
 */
export function packRectangles(items: PackItem[], gap: number): PackResult {
    const count = items.length
    if (count === 0) {
        return { positions: [], width: 0, height: 0 }
    }
    const actual = items.map((item) => ({
        width: Math.max(0, Number.isFinite(item.width) ? item.width : 0),
        height: Math.max(0, Number.isFinite(item.height) ? item.height : 0),
    }))
    const safeGap = Math.max(0, Number.isFinite(gap) ? gap : 0)
    if (count === 1) {
        return { positions: [{ x: 0, y: 0 }], width: actual[0]!.width, height: actual[0]!.height }
    }

    const paddedWidths = actual.map((item) => item.width + safeGap)
    const paddedHeights = actual.map((item) => item.height + safeGap)
    const indices = actual.map((_, index) => index)
    const byHeight = indices.slice().sort(
        (a, b) => actual[b]!.height - actual[a]!.height || actual[b]!.width - actual[a]!.width || a - b,
    )
    const byWidth = indices.slice().sort(
        (a, b) => actual[b]!.width - actual[a]!.width || actual[b]!.height - actual[a]!.height || a - b,
    )
    const byArea = indices.slice().sort(
        (a, b) =>
            actual[b]!.width * actual[b]!.height - actual[a]!.width * actual[a]!.height ||
            actual[b]!.height - actual[a]!.height ||
            a - b,
    )
    const byLongSide = indices.slice().sort(
        (a, b) =>
            Math.max(actual[b]!.width, actual[b]!.height) - Math.max(actual[a]!.width, actual[a]!.height) ||
            actual[b]!.height - actual[a]!.height ||
            a - b,
    )
    const orderings = count > 80 ? [byHeight, byWidth, byArea] : [byHeight, byWidth, byArea, byLongSide, indices]
    const limits = collectCandidateLimits(paddedWidths, paddedHeights, byHeight, byWidth, byArea)

    let best: { positions: PackPosition[]; width: number; height: number; score: number } | null = null
    for (const limit of limits) {
        for (const order of orderings) {
            const packed = packInShelves(actual, paddedWidths, paddedHeights, limit, order)
            const score = scorePack(packed.width, packed.height, actual)
            if (!best || score < best.score - 1e-9) {
                best = { ...packed, score }
            }
        }
    }
    if (!best) {
        return { positions: actual.map(() => ({ x: 0, y: 0 })), width: 0, height: 0 }
    }
    return { positions: best.positions, width: best.width, height: best.height }
}

function packInShelves(
    items: PackItem[],
    paddedWidths: number[],
    paddedHeights: number[],
    limit: number,
    order: number[],
): { positions: PackPosition[]; width: number; height: number } {
    const positions: PackPosition[] = new Array(items.length)
    const shelves: Shelf[] = []
    let nextY = 0
    const tolerance = 1e-6
    for (const index of order) {
        const paddedWidth = paddedWidths[index]!
        const paddedHeight = paddedHeights[index]!
        let shelf = shelves.find(
            (candidate) =>
                candidate.height + tolerance >= paddedHeight && candidate.usedWidth + paddedWidth <= limit + tolerance,
        )
        if (!shelf) {
            shelf = { y: nextY, height: paddedHeight, usedWidth: 0 }
            shelves.push(shelf)
            nextY += paddedHeight
        }
        positions[index] = { x: shelf.usedWidth, y: shelf.y }
        shelf.usedWidth += paddedWidth
    }
    let width = 0
    let height = 0
    for (let index = 0; index < items.length; index += 1) {
        const position = positions[index]!
        width = Math.max(width, position.x + items[index]!.width)
        height = Math.max(height, position.y + items[index]!.height)
    }
    return { positions, width, height }
}

function scorePack(width: number, height: number, items: PackItem[]): number {
    if (width <= 0 || height <= 0) {
        return Number.POSITIVE_INFINITY
    }
    const aspectPenalty = Math.abs(Math.log(width / height))
    const itemArea = items.reduce((sum, item) => sum + item.width * item.height, 0)
    const fill = itemArea / (width * height)
    return aspectPenalty + 0.04 * (1 - fill)
}

function collectCandidateLimits(
    paddedWidths: number[],
    paddedHeights: number[],
    byHeight: number[],
    byWidth: number[],
    byArea: number[],
): number[] {
    const limits = new Set<number>()
    const add = (value: number): void => {
        if (Number.isFinite(value) && value > 0) {
            limits.add(Math.round(value * 1000) / 1000)
        }
    }
    const maxItemWidth = Math.max(...paddedWidths)
    const totalPaddedWidth = paddedWidths.reduce((sum, value) => sum + value, 0)
    const totalPaddedArea = paddedWidths.reduce((sum, value, index) => sum + value * paddedHeights[index]!, 0)
    const idealSide = Math.sqrt(totalPaddedArea)
    add(maxItemWidth)
    add(idealSide)
    add(idealSide * 0.8)
    add(idealSide * 1.2)
    add(totalPaddedWidth)

    const samplePrefixes = (order: number[]): void => {
        const prefix: number[] = []
        let sum = 0
        for (const index of order) {
            sum += paddedWidths[index]!
            prefix.push(sum)
        }
        const stride = Math.max(1, Math.ceil(prefix.length / 40))
        for (let index = 0; index < prefix.length; index += stride) {
            add(prefix[index]!)
        }
        add(prefix[prefix.length - 1] ?? 0)
    }
    samplePrefixes(byHeight)
    samplePrefixes(byWidth)
    samplePrefixes(byArea)

    const upper = Math.min(totalPaddedWidth, Math.max(maxItemWidth, idealSide * 2.2))
    for (let step = 1; step < 20; step += 1) {
        add(maxItemWidth + ((upper - maxItemWidth) * step) / 20)
    }
    return [...limits].sort((a, b) => a - b)
}
