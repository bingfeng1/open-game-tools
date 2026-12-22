import type { BoardGeometry, PuzzleGroup, Rect } from './types'
import { createRng, shuffleInPlace } from './random'

const SCATTER_SEED_SALT = 0x9e3779b9

/**
 * 初始散落：拼块是独立组，打乱顺序后放到画框外的环形槽位中。
 * 槽位由图片、边界尺寸决定，同一 seed 的结果完全一致。
 */
export function createScatteredGroups(board: BoardGeometry, seed: number): PuzzleGroup[] {
    const rng = createRng((seed ^ SCATTER_SEED_SALT) >>> 0)
    const total = board.pieces.length
    const maxPieceWidth = Math.max(...board.pieces.map((piece) => piece.bbox.width))
    const maxPieceHeight = Math.max(...board.pieces.map((piece) => piece.bbox.height))
    const gap = Math.max(4, Math.min(board.cellW, board.cellH) * 0.07)
    const slotW = maxPieceWidth + gap
    const slotH = maxPieceHeight + gap
    const slots = findScatterSlots(board, total, slotW, slotH, gap)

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

function findScatterSlots(
    board: BoardGeometry,
    count: number,
    slotW: number,
    slotH: number,
    gap: number,
): Rect[] {
    let margin = Math.max(slotW, slotH) * 0.8
    for (let attempt = 0; attempt < 80; attempt += 1) {
        const slots = slotsAroundBoard(board, margin, slotW, slotH, gap)
        if (slots.length >= count) {
            return slots
        }
        margin *= 1.14
    }
    throw new Error('拼图桌空间不足，无法散落全部拼块')
}

function slotsAroundBoard(board: BoardGeometry, margin: number, slotW: number, slotH: number, gap: number): Rect[] {
    const worldW = board.width + margin * 2
    const worldH = board.height + margin * 2
    const columns = Math.floor(worldW / slotW)
    const rows = Math.floor(worldH / slotH)
    if (columns < 1 || rows < 1) {
        return []
    }
    const startX = -margin + (worldW - columns * slotW) / 2
    const startY = -margin + (worldH - rows * slotH) / 2
    const exclusion: Rect = {
        x: -gap * 0.3,
        y: -gap * 0.3,
        width: board.width + gap * 0.6,
        height: board.height + gap * 0.6,
    }
    const slots: Rect[] = []

    for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < columns; col += 1) {
            const rect: Rect = {
                x: startX + col * slotW,
                y: startY + row * slotH,
                width: slotW - gap,
                height: slotH - gap,
            }
            if (!rectsIntersect(rect, exclusion)) {
                slots.push(rect)
            }
        }
    }
    return slots
}

function rectsIntersect(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}
