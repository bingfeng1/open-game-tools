import { MAX_PIECES, MIN_PIECES } from './grid'
import { findPreset } from './presets'
import type { SavedSession } from './storage'
import type { Difficulty } from './types'

export const MAX_SAVED_SESSIONS = 8

export interface SavedSummary {
    id: string
    title: string
    thumbnailUrl: string
    ownsThumbnailUrl: boolean
    total: number
    progress: number
    elapsedMs: number
    difficulty: Difficulty
    blindMode: boolean
    updatedAt: number
}

export function newSessionId(): string {
    const cryptoWithUuid = typeof crypto === 'undefined' ? undefined : (crypto as Crypto & { randomUUID?: () => string })
    if (typeof cryptoWithUuid?.randomUUID === 'function') {
        return cryptoWithUuid.randomUUID()
    }
    const randomPart = Math.random().toString(36).slice(2, 10)
    return `puzzle-${Date.now().toString(36)}-${randomPart}`
}

export function isSessionCompatible(session: SavedSession): boolean {
    if (!Number.isInteger(session.cols) || !Number.isInteger(session.rows)) {
        return false
    }
    const total = session.cols * session.rows
    if (total < MIN_PIECES || total > MAX_PIECES) {
        return false
    }
    if (session.targetCount < MIN_PIECES || session.targetCount > MAX_PIECES) {
        return false
    }
    if (session.groups.length === 0) {
        return false
    }
    const seen = new Set<number>()
    for (const group of session.groups) {
        for (const piece of group.pieces) {
            if (piece.id >= total || seen.has(piece.id)) {
                return false
            }
            seen.add(piece.id)
        }
    }
    return seen.size === total
}

export function createSavedSummary(session: SavedSession): SavedSummary | null {
    if (!isSessionCompatible(session)) {
        return null
    }
    let title: string
    let thumbnailUrl: string
    let ownsThumbnailUrl = false
    if (session.image.kind === 'preset') {
        const preset = findPreset(session.image.presetId)
        if (!preset) {
            return null
        }
        title = preset.title
        thumbnailUrl = preset.url
    } else {
        title = session.image.name
        thumbnailUrl = URL.createObjectURL(session.image.blob)
        ownsThumbnailUrl = true
    }
    const total = session.cols * session.rows
    return {
        id: session.id,
        title,
        thumbnailUrl,
        ownsThumbnailUrl,
        total,
        progress: total <= 1 ? 1 : (total - session.groups.length) / (total - 1),
        elapsedMs: session.timer.elapsedMs,
        difficulty: session.difficulty,
        blindMode: session.blindMode === true,
        updatedAt: session.updatedAt,
    }
}
