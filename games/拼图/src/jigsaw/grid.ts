export const MIN_PIECES = 6
export const MAX_PIECES = 300

export interface GridSpec {
    target: number
    cols: number
    rows: number
    count: number
    aspect: number
}

interface Candidate {
    cols: number
    rows: number
    count: number
    score: number
    aspectError: number
    countError: number
}

/**
 * 按目标片数和原图比例求行列。实际数量可能略偏离目标，优先让每片接近正方形。
 */
export function chooseGrid(target: number, width: number, height: number): GridSpec {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        throw new Error('图片尺寸无效')
    }
    if (!Number.isFinite(target)) {
        throw new Error('目标片数无效')
    }

    const safeTarget = Math.min(MAX_PIECES, Math.max(MIN_PIECES, Math.round(target)))
    const aspect = width / height
    let best: Candidate | null = null

    for (let cols = 1; cols <= MAX_PIECES; cols += 1) {
        for (let rows = 1; rows <= Math.floor(MAX_PIECES / cols); rows += 1) {
            const count = cols * rows
            if (count < MIN_PIECES) {
                continue
            }
            const aspectError = Math.abs(Math.log(cols / (aspect * rows)))
            const countError = Math.abs(Math.log(count / safeTarget))
            const candidate: Candidate = {
                cols,
                rows,
                count,
                score: aspectError + 1.5 * countError,
                aspectError,
                countError,
            }
            if (best === null || isBetter(candidate, best, width >= height)) {
                best = candidate
            }
        }
    }

    if (best === null) {
        throw new Error('无法为这张图片生成拼图')
    }

    return {
        target: safeTarget,
        cols: best.cols,
        rows: best.rows,
        count: best.count,
        aspect,
    }
}

function isBetter(candidate: Candidate, current: Candidate, landscapeImage: boolean): boolean {
    const epsilon = 1e-12
    if (candidate.score < current.score - epsilon) {
        return true
    }
    if (candidate.score > current.score + epsilon) {
        return false
    }
    const candidateAligned = landscapeImage ? candidate.cols >= candidate.rows : candidate.cols <= candidate.rows
    const currentAligned = landscapeImage ? current.cols >= current.rows : current.cols <= current.rows
    if (candidateAligned !== currentAligned) {
        return candidateAligned
    }
    if (candidate.rows !== current.rows) {
        return candidate.rows < current.rows
    }
    return candidate.cols < current.cols
}

export function recommendTarget(width: number, height: number): number {
    const shortSide = Math.min(width, height)
    if (shortSide < 600) {
        return 12
    }
    if (shortSide < 1000) {
        return 24
    }
    if (shortSide < 1800) {
        return 48
    }
    return 96
}
