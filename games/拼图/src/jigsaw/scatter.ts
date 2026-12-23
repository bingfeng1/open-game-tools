import type { BoardGeometry, PuzzleGroup, Rect } from './types'
import { createRng, shuffleInPlace } from './random'

const SCATTER_SEED_SALT = 0x9e3779b9

const TARGET_LAYOUT_ASPECT = 1.6

interface ScatterMetrics {
    gap: number
    slotW: number
    slotH: number
    regionGap: number
    trayMinX: number
}

function getScatterMetrics(board: BoardGeometry): ScatterMetrics {
    const maxPieceWidth = Math.max(...board.pieces.map((piece) => piece.bbox.width))
    const maxPieceHeight = Math.max(...board.pieces.map((piece) => piece.bbox.height))
    const gap = Math.max(4, Math.min(board.cellW, board.cellH) * 0.07)
    const slotW = maxPieceWidth + gap
    const slotH = maxPieceHeight + gap
    const regionGap = Math.max(slotW, slotH) * 0.65
    return { gap, slotW, slotH, regionGap, trayMinX: board.width + regionGap }
}

/**
 * 两栏分割线所在的世界 X：左栏拼图完整落在这条线左侧，右栏拼图完整落在线右侧。
 * 线和初始待拼区之间留出一段安全间距，宽度大于最大吸附容差，防止跨栏吸附。
 */
export function getWorkspacePaneBoundaryX(board: BoardGeometry): number {
    const metrics = getScatterMetrics(board)
    const safeGap = Math.max(12, Math.min(board.cellW, board.cellH) * 0.35)
    return Math.max(board.width + metrics.gap, metrics.trayMinX - safeGap)
}

/**
 * 初始散落：拼块是独立组，打乱顺序后排到画框右侧的矩形槽位网格中。
 * 画框保持在左侧（世界原点），所有拼块都在画框右边，不再从四周环绕。
 * 槽位由图片、边界尺寸和片数决定，同一 seed 的结果完全一致。
 */
export function createScatteredGroups(board: BoardGeometry, seed: number): PuzzleGroup[] {
    const rng = createRng((seed ^ SCATTER_SEED_SALT) >>> 0)
    const total = board.pieces.length
    const { gap, slotW, slotH, regionGap } = getScatterMetrics(board)
    const slots = rightSideSlots(board, total, slotW, slotH, gap, regionGap)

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
            pieces: [
                {
                    id: pieceId,
                    x: slotCenterX - pieceCenterX,
                    y: slotCenterY - pieceCenterY,
                },
            ],
        }
    })
}

function rightSideSlots(
    board: BoardGeometry,
    count: number,
    slotW: number,
    slotH: number,
    gap: number,
    regionGap: number,
): Rect[] {
    // 在“行数 × 列数”的整数网格里选一种，让整个桌面（左画框 + 右侧拼块区）
    // 在常见宽屏桌面上能尽量大地完整显示；拼块区保持紧凑，不拉成长条。
    let bestRows = 1
    let bestFit = -Infinity
    let bestArea = Infinity
    for (let rows = 1; rows <= count; rows += 1) {
        const columns = Math.ceil(count / rows)
        const worldW = board.width + regionGap + columns * slotW
        const worldH = Math.max(board.height, rows * slotH)
        const fit = Math.min(TARGET_LAYOUT_ASPECT / worldW, 1 / worldH)
        const area = worldW * worldH
        if (fit > bestFit || (fit === bestFit && area < bestArea)) {
            bestFit = fit
            bestRows = rows
            bestArea = area
        }
    }

    const columns = Math.ceil(count / bestRows)
    const blockHeight = bestRows * slotH
    // 拼块区相对画框垂直居中；如果拼块区比画框高，画框就在整体中垂直居中。
    const startX = board.width + regionGap
    const startY = (board.height - blockHeight) / 2
    const slots: Rect[] = []
    for (let row = 0; row < bestRows; row += 1) {
        for (let col = 0; col < columns; col += 1) {
            slots.push({
                x: startX + col * slotW,
                y: startY + row * slotH,
                width: slotW - gap,
                height: slotH - gap,
            })
        }
    }
    return slots
}
