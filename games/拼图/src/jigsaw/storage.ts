import type { Difficulty, SavedGroup } from './types'

export interface SavedSession {
    version: 2
    difficulty: Difficulty
    image:
        | { kind: 'preset'; presetId: string }
        | { kind: 'custom'; blob: Blob; name: string }
    targetCount: number
    cols: number
    rows: number
    seed: number
    groups: SavedGroup[]
    timer: { started: boolean; elapsedMs: number }
    moves: number
    hints: number
    updatedAt: number
}

export interface SessionReadResult {
    session: SavedSession | null
    invalid: boolean
}

const DB_NAME = 'open-game-tools-jigsaw'
const STORE_NAME = 'session'
const CURRENT_KEY = 'current'
const DB_VERSION = 1

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
    if (!databasePromise) {
        databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB 不可用'))
                return
            }
            const request = indexedDB.open(DB_NAME, DB_VERSION)
            request.onupgradeneeded = () => {
                const db = request.result
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME)
                }
            }
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error ?? new Error('无法打开本地存档'))
            request.onblocked = () => reject(new Error('本地存档被其他页面占用'))
        })
    }
    return databasePromise
}

export async function readSession(): Promise<SessionReadResult> {
    const db = await openDatabase()
    return await new Promise<SessionReadResult>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readonly')
        const request = transaction.objectStore(STORE_NAME).get(CURRENT_KEY)
        request.onsuccess = () => {
            const value: unknown = request.result
            if (value === undefined || value === null) {
                resolve({ session: null, invalid: false })
                return
            }
            const session = normalizeSession(value)
            resolve(session ? { session, invalid: false } : { session: null, invalid: true })
        }
        request.onerror = () => reject(request.error ?? new Error('无法读取本地存档'))
    })
}

export async function writeSession(session: SavedSession): Promise<void> {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite')
        transaction.objectStore(STORE_NAME).put(session, CURRENT_KEY)
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('无法保存本地进度'))
        transaction.onabort = () => reject(transaction.error ?? new Error('本地进度保存被中止'))
    })
}

export async function clearSession(): Promise<void> {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite')
        transaction.objectStore(STORE_NAME).delete(CURRENT_KEY)
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('无法清除本地进度'))
        transaction.onabort = () => reject(transaction.error ?? new Error('本地进度清除被中止'))
    })
}

/**
 * v1 是单偏移量分组；读取时转成 v2 的逐片位置（全部留在原偏移）。
 * v2 增加 difficulty，并支持困难模式的错误咬合和逐片位置。
 */
function normalizeSession(value: unknown): SavedSession | null {
    if (!isRecord(value) || !hasCommonFields(value) || !Array.isArray(value.groups) || value.groups.length === 0) {
        return null
    }
    if (value.version === 2) {
        if (value.difficulty !== 'easy' && value.difficulty !== 'hard') {
            return null
        }
        if (!value.groups.every(isSavedGroupV2)) {
            return null
        }
        return value as unknown as SavedSession
    }
    if (value.version === 1) {
        const groups = upgradeLegacyGroups(value.groups)
        if (!groups) {
            return null
        }
        return {
            version: 2,
            difficulty: 'easy',
            image: value.image as SavedSession['image'],
            targetCount: value.targetCount as number,
            cols: value.cols as number,
            rows: value.rows as number,
            seed: value.seed as number,
            groups,
            timer: value.timer as SavedSession['timer'],
            moves: value.moves as number,
            hints: value.hints as number,
            updatedAt: value.updatedAt as number,
        }
    }
    return null
}

function upgradeLegacyGroups(rawGroups: unknown[]): SavedGroup[] | null {
    const groups: SavedGroup[] = []
    for (const raw of rawGroups) {
        if (
            !isRecord(raw) ||
            !Array.isArray(raw.pieceIds) ||
            raw.pieceIds.length === 0 ||
            !raw.pieceIds.every(isNonNegativeInteger) ||
            !isFiniteNumber(raw.dx) ||
            !isFiniteNumber(raw.dy)
        ) {
            return null
        }
        groups.push({
            pieces: raw.pieceIds.map((id) => ({ id, x: raw.dx as number, y: raw.dy as number })),
        })
    }
    return groups
}

function hasCommonFields(value: Record<string, unknown>): boolean {
    if (!isNonNegativeInteger(value.targetCount) || !isNonNegativeInteger(value.cols) || !isNonNegativeInteger(value.rows)) {
        return false
    }
    if (!isNonNegativeInteger(value.seed) || !isNonNegativeInteger(value.moves) || !isNonNegativeInteger(value.hints)) {
        return false
    }
    if (!isRecord(value.timer) || typeof value.timer.started !== 'boolean' || !isFiniteNumber(value.timer.elapsedMs)) {
        return false
    }
    if (value.timer.elapsedMs < 0 || !isFiniteNumber(value.updatedAt)) {
        return false
    }
    return isSavedImage(value.image)
}

function isSavedImage(value: unknown): value is SavedSession['image'] {
    if (!isRecord(value)) {
        return false
    }
    if (value.kind === 'preset') {
        return typeof value.presetId === 'string' && value.presetId.length > 0
    }
    if (value.kind === 'custom') {
        return typeof value.name === 'string' && value.blob instanceof Blob
    }
    return false
}

function isSavedGroupV2(value: unknown): value is SavedGroup {
    if (!isRecord(value) || !Array.isArray(value.pieces) || value.pieces.length === 0) {
        return false
    }
    return value.pieces.every(
        (piece) =>
            isRecord(piece) && isNonNegativeInteger(piece.id) && isFiniteNumber(piece.x) && isFiniteNumber(piece.y),
    )
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
