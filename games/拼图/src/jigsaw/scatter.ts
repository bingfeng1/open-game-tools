import { ROTATIONS } from './rotation'
import type { BoardGeometry, PuzzleGroup, Rect, Rotation } from './types'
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
    // 普通/困难模式的拼块会绕自己的格心旋转 90°，凸耳相对格心不一定对称；
    // 槽位按“格心到凸耳包围盒的最远距离”留成正方形，任意朝向都放得下。
    const maxHalfExtent = Math.max(
        ...board.pieces.flatMap((piece) => {
            const centerX = (piece.col + 0.5) * board.cellW
            const centerY = (piece.row + 0.5) * board.cellH
            return [
                centerX - piece.bbox.x,
                piece.bbox.x + piece.bbox.width - centerX,
                centerY - piece.bbox.y,
                piece.bbox.y + piece.bbox.height - centerY,
            ]
        }),
    )
    const gap = Math.max(4, Math.min(board.cellW, board.cellH) * 0.07)
    const slotW = maxHalfExtent * 2 + gap
    const slotH = maxHalfExtent * 2 + gap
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
export function createScatteredGroups(board: BoardGeometry, seed: number, rotate = false, flip = false): PuzzleGroup[] {
    const rng = createRng((seed ^ SCATTER_SEED_SALT) >>> 0)
    const total = board.pieces.length
    const { gap, slotW, slotH, regionGap } = getScatterMetrics(board)
    const slots = rightSideSlots(board, total, slotW, slotH, gap, regionGap)

    const shuffledSlots = shuffleInPlace(slots.slice(), rng)
    const pieceOrder = board.pieces.map((piece) => piece.id)
    shuffleInPlace(pieceOrder, rng)
    const rotations: Rotation[] = rotate
        ? pieceOrder.map(() => ROTATIONS[Math.floor(rng() * ROTATIONS.length)] ?? 0)
        : pieceOrder.map(() => 0)
    const flippedStates: boolean[] = flip ? pieceOrder.map(() => rng() < 0.5) : pieceOrder.map(() => false)

    return pieceOrder.map((pieceId, index) => {
        const piece = board.pieces[pieceId]
        const slot = shuffledSlots[index % shuffledSlots.length]
        if (!piece || !slot) {
            throw new Error('无法为拼图分配初始位置')
        }
        const slotCenterX = slot.x + slot.width / 2
        const slotCenterY = slot.y + slot.height / 2
        const gridCenterX = (piece.col + 0.5) * board.cellW
        const gridCenterY = (piece.row + 0.5) * board.cellH
        return {
            id: pieceId,
            pieces: [
                {
                    id: pieceId,
                    x: slotCenterX - gridCenterX,
                    y: slotCenterY - gridCenterY,
                    rotation: rotations[index] ?? 0,
                    flipped: flippedStates[index] ?? false,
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
