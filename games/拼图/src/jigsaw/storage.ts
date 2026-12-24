import { isRotation, normalizeRotation } from './rotation'
import { newSessionId } from './session'
import type { Difficulty, PuzzleFrame, SavedGroup, ScatterSide } from './types'

export interface SavedSession {
    version: 5
    blindMode: boolean
    trays: string[]
    /** 待拼区所在位置：左下角（默认，横排）或右侧（竖排）；旧记录缺省按左下角。 */
    scatterSide?: ScatterSide
    /**
     * 2 = 画框右侧已留出放置零散拼图的缓冲区。旧记录没有该字段，继续时会把旧待拼区的
     * 拼图整体右移到新边界外（migrateLegacyScatterLayout），再写回 2。
     */
    scatterLayoutVersion?: number
    id: string
    difficulty: Difficulty
    image:
        | { kind: 'preset'; presetId: string }
        | { kind: 'custom'; blob: Blob; name: string }
    targetCount: number
    cols: number
    rows: number
    seed: number
    groups: SavedGroup[]
    frames: PuzzleFrame[]
    timer: { started: boolean; elapsedMs: number }
    moves: number
    hints: number
    updatedAt: number
}

export interface SessionsReadResult {
    sessions: SavedSession[]
    invalid: number
}

const DB_NAME = 'open-game-tools-jigsaw'
const STORE_NAME = 'session'
const LEGACY_KEY = 'current'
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

/**
 * 读取全部暂存。旧的单个 current 记录（v1/v2）按新的 session id 迁移为 v3，
 * 其余有效存档原样返回，并按最近更新时间排序。
 */
export async function readSessions(): Promise<SessionsReadResult> {
    const db = await openDatabase()
    const rows = await readAllRows(db)
    const sessions: SavedSession[] = []
    const repairs: Array<{ oldKey: IDBValidKey; session: SavedSession }> = []
    let invalid = 0

    for (const row of rows) {
        const normalized = normalizeSession(row.value)
        if (!normalized) {
            invalid += 1
            continue
        }
        if (!normalized.id) {
            normalized.id =
                typeof row.key === 'string' && row.key !== LEGACY_KEY ? row.key : newSessionId()
        }
        if (normalized.id !== row.key) {
            repairs.push({ oldKey: row.key, session: normalized })
        }
        sessions.push(normalized)
    }

    if (repairs.length > 0) {
        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readwrite')
            const store = transaction.objectStore(STORE_NAME)
            for (const repair of repairs) {
                store.put(repair.session, repair.session.id)
                if (repair.oldKey !== repair.session.id) {
                    store.delete(repair.oldKey)
                }
            }
            transaction.oncomplete = () => resolve()
            transaction.onerror = () => reject(transaction.error ?? new Error('无法迁移本地存档'))
            transaction.onabort = () => reject(transaction.error ?? new Error('本地存档迁移被中止'))
        })
    }

    sessions.sort((a, b) => b.updatedAt - a.updatedAt)
    return { sessions, invalid }
}

export async function writeSession(session: SavedSession): Promise<void> {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite')
        transaction.objectStore(STORE_NAME).put(session, session.id)
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('无法保存本地进度'))
        transaction.onabort = () => reject(transaction.error ?? new Error('本地进度保存被中止'))
    })
}

export async function clearSession(id: string): Promise<void> {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite')
        transaction.objectStore(STORE_NAME).delete(id)
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('无法清除本地进度'))
        transaction.onabort = () => reject(transaction.error ?? new Error('本地进度清除被中止'))
    })
}

async function readAllRows(db: IDBDatabase): Promise<Array<{ key: IDBValidKey; value: unknown }>> {
    return await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readonly')
        const store = transaction.objectStore(STORE_NAME)
        const keysRequest = store.getAllKeys()
        const valuesRequest = store.getAll()
        let keys: IDBValidKey[] | null = null
        let values: unknown[] | null = null
        const finish = (): void => {
            if (keys && values) {
                resolve(keys.map((key, index) => ({ key, value: values?.[index] })))
            }
        }
        keysRequest.onsuccess = () => {
            keys = keysRequest.result
            finish()
        }
        valuesRequest.onsuccess = () => {
            values = valuesRequest.result
            finish()
        }
        keysRequest.onerror = () => reject(keysRequest.error ?? new Error('无法读取本地存档'))
        valuesRequest.onerror = () => reject(valuesRequest.error ?? new Error('无法读取本地存档'))
    })
}

/**
 * v5 增加每个拼块的 rotation（0/90/180/270）和 normal 难度；v4 增加命名分组框 frames；
 * v3 是带 id 的多槽逐片位置存档；v2/v1 是单槽旧版，会补一个空 id 并由 readSessions
 * 补成稳定 id。旧版本的拼块位置一律迁移为 0°（正向）。
 */
function normalizeSession(value: unknown): SavedSession | null {
    if (!isRecord(value) || !hasCommonFields(value) || !Array.isArray(value.groups) || value.groups.length === 0) {
        return null
    }
    if (value.version === 5) {
        if (typeof value.id !== 'string' || value.id.length === 0) {
            return null
        }
        if (
            value.difficulty !== 'easy' &&
            value.difficulty !== 'normal' &&
            value.difficulty !== 'hard' &&
            value.difficulty !== 'hell'
        ) {
            return null
        }
        if (!value.groups.every(isSavedGroupV5) || !Array.isArray(value.frames) || !value.frames.every(isPuzzleFrame)) {
            return null
        }
        if (value.blindMode !== undefined && typeof value.blindMode !== 'boolean') {
            return null
        }
        if (
            value.trays !== undefined &&
            (!Array.isArray(value.trays) || !value.trays.every((tray) => typeof tray === 'string' && tray.length > 0))
        ) {
            return null
        }
        const trays = Array.isArray(value.trays) && value.trays.length > 0 ? (value.trays as string[]) : ['tray-1']
        if (value.scatterSide !== undefined && value.scatterSide !== 'bottom' && value.scatterSide !== 'right') {
            return null
        }
        if (value.scatterLayoutVersion !== undefined && value.scatterLayoutVersion !== 2) {
            return null
        }
        return {
            ...value,
            groups: withDefaultRotation(value.groups as SavedGroup[]),
            blindMode: value.blindMode === true,
            trays,
            scatterSide: value.scatterSide === 'right' ? 'right' : 'bottom',
        } as unknown as SavedSession
    }
    if (value.version === 4) {
        if (typeof value.id !== 'string' || value.id.length === 0) {
            return null
        }
        if (value.difficulty !== 'easy' && value.difficulty !== 'hard') {
            return null
        }
        if (!value.groups.every(isSavedGroupV2) || !Array.isArray(value.frames) || !value.frames.every(isPuzzleFrame)) {
            return null
        }
        return upgradedSession(value, value.difficulty, value.groups as SavedGroup[], value.id, value.frames as PuzzleFrame[])
    }
    if (value.version === 3) {
        if (typeof value.id !== 'string' || value.id.length === 0) {
            return null
        }
        if (value.difficulty !== 'easy' && value.difficulty !== 'hard') {
            return null
        }
        if (!value.groups.every(isSavedGroupV2)) {
            return null
        }
        return upgradedSession(value, value.difficulty, value.groups, value.id, [])
    }
    if (value.version === 2) {
        if (value.difficulty !== 'easy' && value.difficulty !== 'hard') {
            return null
        }
        if (!value.groups.every(isSavedGroupV2)) {
            return null
        }
        return upgradedSession(value, value.difficulty, value.groups, '', [])
    }
    if (value.version === 1) {
        const groups = upgradeLegacyGroups(value.groups)
        if (!groups) {
            return null
        }
        return upgradedSession(value, 'easy', groups, '', [])
    }
    return null
}

function upgradedSession(
    value: Record<string, unknown>,
    difficulty: Difficulty,
    groups: SavedGroup[],
    id: string,
    frames: PuzzleFrame[],
): SavedSession {
    return {
        version: 5,
        id,
        difficulty,
        blindMode: false,
        trays: ['tray-1'],
        scatterSide: 'bottom',
        image: value.image as SavedSession['image'],
        targetCount: value.targetCount as number,
        cols: value.cols as number,
        rows: value.rows as number,
        seed: value.seed as number,
        groups: withDefaultRotation(groups),
        frames,
        timer: value.timer as SavedSession['timer'],
        moves: value.moves as number,
        hints: value.hints as number,
        updatedAt: value.updatedAt as number,
    }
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

function isPuzzleFrame(value: unknown): value is PuzzleFrame {
    if (!isRecord(value)) {
        return false
    }
    return (
        isPositiveInteger(value.id) &&
        typeof value.name === 'string' &&
        value.name.trim().length > 0 &&
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.y) &&
        isFiniteNumber(value.width) &&
        isFiniteNumber(value.height) &&
        value.width > 0 &&
        value.height > 0
    )
}

function isPositiveInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function withDefaultRotation(groups: SavedGroup[]): SavedGroup[] {
    return groups.map((group) => ({
        ...group,
        pieces: group.pieces.map((piece) => ({
            ...piece,
            rotation: normalizeRotation(piece.rotation ?? 0),
            flipped: piece.flipped === true,
        })),
    }))
}

function isSavedGroupV5(value: unknown): value is SavedGroup {
    if (!isSavedGroupV2(value)) {
        return false
    }
    if (value.trayId !== undefined && typeof value.trayId !== 'string') {
        return false
    }
    return value.pieces.every(
        (piece) =>
            isRotation((piece as { rotation?: unknown }).rotation) &&
            (piece.flipped === undefined || typeof piece.flipped === 'boolean'),
    )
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
