import type { SavedGroup } from './types'

export interface SavedSession {
    version: 1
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
            } else if (isSavedSession(value)) {
                resolve({ session: value, invalid: false })
            } else {
                resolve({ session: null, invalid: true })
            }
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

export function isSavedSession(value: unknown): value is SavedSession {
    if (!isRecord(value) || value.version !== 1) {
        return false
    }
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
    if (!isSavedImage(value.image)) {
        return false
    }
    if (!Array.isArray(value.groups) || value.groups.length === 0) {
        return false
    }
    return value.groups.every(isSavedGroup)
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

function isSavedGroup(value: unknown): value is SavedGroup {
    if (!isRecord(value) || !Array.isArray(value.pieceIds) || value.pieceIds.length === 0) {
        return false
    }
    if (!isFiniteNumber(value.dx) || !isFiniteNumber(value.dy)) {
        return false
    }
    return value.pieceIds.every(isNonNegativeInteger)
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
