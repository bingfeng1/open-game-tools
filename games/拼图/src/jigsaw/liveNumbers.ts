import { createRng, shuffleInPlace } from './random'

/**
 * 直播模式的随机编号：与拼块原图位置、散落顺序无关，同一局 seed 下保持稳定。
 * 用独立盐值派生随机序列，避免和散落/旋转用的随机序列产生关联。
 */
export function createPieceNumbers(pieceCount: number, seed: number): Map<number, number> {
    const numbers = Array.from({ length: pieceCount }, (_, index) => index + 1)
    shuffleInPlace(numbers, createRng((seed ^ 0x9e3779b9) >>> 0))
    const byPieceId = new Map<number, number>()
    numbers.forEach((number, pieceId) => byPieceId.set(pieceId, number))
    return byPieceId
}
