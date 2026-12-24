import { placedVisualBounds, ROTATIONS } from './rotation'
import type {
    BoardGeometry,
    PuzzleFrame,
    PuzzleGroup,
    Rect,
    Rotation,
    SavedGroup,
    ScatterOrientation,
} from './types'
import { createRng, shuffleInPlace } from './random'

const SCATTER_SEED_SALT = 0x9e3779b9

// 左下“待拼区”默认约 2.2–2.6:1（宽扁）；移到右侧时把同一网格转置成竖长（约 1:2.3）。
const TARGET_TRAY_ASPECT = 2.3

interface ScatterMetrics {
    gap: number
    slotW: number
    slotH: number
    regionGap: number
    trayMinX: number
    boundaryX: number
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
    const safeGap = Math.max(12, Math.min(board.cellW, board.cellH) * 0.35)
    // 左上拼图板在画框右侧留出约 3 个槽位的空白区，玩家可以像画框左侧一样，
    // 把零散拼图临时放在画框右边（不会被“夹”回画框里）。
    // 待拼区（世界右侧）从这条边界再往右 safeGap 处开始，保证左栏拼图不会越过世界分界线。
    const rightLooseRoom = Math.max(slotW, slotH) * 3
    const boundaryX = board.width + rightLooseRoom
    const trayMinX = boundaryX + safeGap
    return { gap, slotW, slotH, regionGap: trayMinX - board.width, trayMinX, boundaryX }
}

/**
 * 左栏拼图可到达的最右界（也是两栏归属的世界分界 X）：左栏拼图完整落在这条线左侧，
 * 右栏拼图完整落在线右侧。画框右边这段空间是左上拼图板留给零散拼图的缓冲，
 * 再往右留出 safeGap 后才开始初始待拼区。
 */
export function getWorkspacePaneBoundaryX(board: BoardGeometry): number {
    return getScatterMetrics(board).boundaryX
}

/** 旧版（没有画框右侧零散拼图缓冲区）的两栏世界分界。只用于迁移旧存档。 */
function getLegacyWorkspacePaneBoundaryX(board: BoardGeometry): number {
    const metrics = getScatterMetrics(board)
    const safeGap = Math.max(12, Math.min(board.cellW, board.cellH) * 0.35)
    return Math.max(board.width + metrics.gap, board.width + Math.max(metrics.slotW, metrics.slotH) * 0.65 - safeGap)
}

export interface LegacyScatterMigration {
    groups: SavedGroup[]
    frames: PuzzleFrame[]
    shiftedGroupCount: number
}

/**
 * 旧存档迁移：旧版世界分界紧贴画框右侧，旧待拼区（世界右侧）的拼图按旧分界归类。
 * 新版在画框右侧留出了放置零散拼图的缓冲区，所以把旧存档中按旧分界属于待拼区的组
 * 整体右移到新分界右侧（保持相对布局、进度、朝向不变），左栏组与托盘组不动；
 * 右栏的命名分组框也一起平移。迁移后存档由 composable 写回新版标记，避免重复平移。
 */
export function migrateLegacyScatterLayout(
    board: BoardGeometry,
    groups: SavedGroup[],
    frames: PuzzleFrame[],
): LegacyScatterMigration {
    const legacyBoundary = getLegacyWorkspacePaneBoundaryX(board)
    const boundary = getWorkspacePaneBoundaryX(board)
    const delta = boundary - legacyBoundary
    let shiftedGroupCount = 0
    const nextGroups = groups.map((group) => {
        if (group.trayId || delta <= 0) {
            return group
        }
        let minX = Number.POSITIVE_INFINITY
        let maxX = Number.NEGATIVE_INFINITY
        for (const placed of group.pieces) {
            const piece = board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const bounds = placedVisualBounds(
                piece,
                {
                    id: placed.id,
                    x: placed.x,
                    y: placed.y,
                    rotation: placed.rotation ?? 0,
                    flipped: placed.flipped === true,
                },
                board.cellW,
                board.cellH,
            )
            minX = Math.min(minX, bounds.x)
            maxX = Math.max(maxX, bounds.x + bounds.width)
        }
        if (!Number.isFinite(minX) || (minX + maxX) / 2 < legacyBoundary) {
            return group
        }
        shiftedGroupCount += 1
        return {
            ...group,
            pieces: group.pieces.map((placed) => ({ ...placed, x: placed.x + delta })),
        }
    })
    const nextFrames = frames.map((frame) =>
        delta > 0 && frame.x + frame.width / 2 >= legacyBoundary ? { ...frame, x: frame.x + delta } : frame,
    )
    return { groups: nextGroups, frames: nextFrames, shiftedGroupCount }
}

/**
 * 初始散落：拼块是独立组，打乱顺序后排到画框右侧的矩形槽位网格中。
 * 画框保持在左侧（世界原点），所有拼块都在画框右边，不再从四周环绕。
 * 槽位由图片、边界尺寸和片数决定，同一 seed 的结果完全一致。
 * orientation 只决定槽位按行（横排）还是按列（竖排）填充；竖排槽位是横排网格的转置。
 */
export function createScatteredGroups(
    board: BoardGeometry,
    seed: number,
    rotate = false,
    flip = false,
    orientation: ScatterOrientation = 'horizontal',
): PuzzleGroup[] {
    const rng = createRng((seed ^ SCATTER_SEED_SALT) >>> 0)
    const total = board.pieces.length
    const { gap, slotW, slotH, regionGap } = getScatterMetrics(board)
    const slots = rightSideSlots(board, total, slotW, slotH, gap, regionGap, orientation)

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

/**
 * “整理”散落拼图用槽位：仍以初始散落槽位为下限，若有合并组则按最大组包围盒放大槽位，
 * 保证所有组（含已拼合的组）互不重叠；只放完整组、不改组内相对位置。
 */
export function getScatterArrangeSlots(
    board: BoardGeometry,
    items: ReadonlyArray<{ width: number; height: number }>,
    orientation: ScatterOrientation,
): Rect[] {
    if (items.length === 0) {
        return []
    }
    const metrics = getScatterMetrics(board)
    const maxItemWidth = Math.max(...items.map((item) => item.width))
    const maxItemHeight = Math.max(...items.map((item) => item.height))
    const slotW = Math.max(metrics.slotW, maxItemWidth + metrics.gap)
    const slotH = Math.max(metrics.slotH, maxItemHeight + metrics.gap)
    const regionGap = Math.max(metrics.regionGap, Math.max(slotW, slotH) * 0.65)
    return layoutSlots(board, items.length, slotW, slotH, metrics.gap, regionGap, orientation)
}

function layoutSlots(
    board: BoardGeometry,
    count: number,
    slotW: number,
    slotH: number,
    gap: number,
    regionGap: number,
    orientation: ScatterOrientation,
): Rect[] {
    if (count <= 0) {
        return []
    }
    // 行×列的初始网格直接以“左下待拼区”的宽扁形状为目标（而不是旧布局的整张桌面）。
    // 同一片数下，比例越接近该窗格，相机 fit 后拼块就越大、左右空余越少。
    let bestRows = 1
    let bestError = Infinity
    let bestArea = Infinity
    for (let rows = 1; rows <= count; rows += 1) {
        const columns = Math.ceil(count / rows)
        const blockW = columns * slotW
        const blockH = rows * slotH
        const aspectError = Math.abs(Math.log(blockW / blockH / TARGET_TRAY_ASPECT))
        const area = blockW * blockH
        if (
            aspectError < bestError - 1e-9 ||
            (Math.abs(aspectError - bestError) <= 1e-9 && area < bestArea)
        ) {
            bestError = aspectError
            bestRows = rows
            bestArea = area
        }
    }

    const horizontalColumns = Math.ceil(count / bestRows)
    // 竖排 = 横排网格的转置：列数取横排的行数，逐列自上而下填充。
    const rows = orientation === 'vertical' ? horizontalColumns : bestRows
    const columns = orientation === 'vertical' ? bestRows : horizontalColumns
    const blockHeight = rows * slotH
    // 拼块区相对画框垂直居中；如果拼块区比画框高，画框就在整体中垂直居中。
    const startX = board.width + regionGap
    const startY = (board.height - blockHeight) / 2
    const slots: Rect[] = []
    if (orientation === 'vertical') {
        for (let col = 0; col < columns; col += 1) {
            for (let row = 0; row < rows; row += 1) {
                slots.push({
                    x: startX + col * slotW,
                    y: startY + row * slotH,
                    width: slotW - gap,
                    height: slotH - gap,
                })
            }
        }
    } else {
        for (let row = 0; row < rows; row += 1) {
            for (let col = 0; col < columns; col += 1) {
                slots.push({
                    x: startX + col * slotW,
                    y: startY + row * slotH,
                    width: slotW - gap,
                    height: slotH - gap,
                })
            }
        }
    }
    return slots
}

function rightSideSlots(
    board: BoardGeometry,
    count: number,
    slotW: number,
    slotH: number,
    gap: number,
    regionGap: number,
    orientation: ScatterOrientation,
): Rect[] {
    return layoutSlots(board, count, slotW, slotH, gap, regionGap, orientation)
}
