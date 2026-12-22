/** 小型确定性 PRNG，同一 seed 永远生成同一局拼图。 */
export function createRng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let value = Math.imul(state ^ (state >>> 15), state | 1)
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
}

export function newSeed(): number {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        return crypto.getRandomValues(new Uint32Array(1))[0] ?? 1
    }
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0
}

export function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
    for (let index = items.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(rng() * (index + 1))
        const value = items[index]
        items[index] = items[swap]
        items[swap] = value
    }
    return items
}
