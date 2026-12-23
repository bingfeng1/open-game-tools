import { placedCellRect, placedVisualBounds } from './rotation'
import type { BoardGeometry, MinimapGeometry, MinimapPieceRect, PuzzleFrame, PuzzleGroup } from './types'

/**
 * 小地图的纯几何快照：画框、每个拼块的单元格位置，以及包含凸耳的完整世界范围。
 * 使用单元格矩形绘制，保证相邻拼块的圆头凸耳不会让地图显得更拥挤。
 */
export function buildMinimapGeometry(
    board: BoardGeometry,
    groups: PuzzleGroup[],
    frames: PuzzleFrame[] = [],
): MinimapGeometry {
    const { cellW, cellH } = board
    let minX = 0
    let minY = 0
    let maxX = board.width
    let maxY = board.height
    const pieces: MinimapPieceRect[] = []
    for (const group of groups) {
        for (const placed of group.pieces) {
            const piece = board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const cell = placedCellRect(piece, placed, cellW, cellH)
            pieces.push({ id: piece.id, ...cell })
            const bounds = placedVisualBounds(piece, placed, cellW, cellH)
            minX = Math.min(minX, bounds.x)
            minY = Math.min(minY, bounds.y)
            maxX = Math.max(maxX, bounds.x + bounds.width)
            maxY = Math.max(maxY, bounds.y + bounds.height)
        }
    }
    for (const frame of frames) {
        minX = Math.min(minX, frame.x)
        minY = Math.min(minY, frame.y)
        maxX = Math.max(maxX, frame.x + frame.width)
        maxY = Math.max(maxY, frame.y + frame.height)
    }
    return {
        bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
        board: { x: 0, y: 0, width: board.width, height: board.height },
        pieces,
        frames: frames.map((frame) => ({ ...frame })),
    }
}
