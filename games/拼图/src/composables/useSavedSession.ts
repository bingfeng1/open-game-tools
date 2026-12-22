import { ref } from 'vue'
import { createSavedSummary, type SavedSummary } from '../jigsaw/session'
import { clearSession, readSessions, writeSession, type SavedSession } from '../jigsaw/storage'
import type { SaveState } from '../jigsaw/types'

interface SavedSessionOptions {
    buildSession: () => SavedSession | null
    showToast: (message: string) => void
}

/**
 * 多局暂存的 IndexedDB 存取队列。每局用独立 id 存一条记录；
 * 摘要列表按最近更新排序，删除/完成只影响对应的一局。
 */
export function useSavedSession(options: SavedSessionOptions) {
    const savedSummaries = ref<SavedSummary[]>([])
    const saveState = ref<SaveState>('idle')
    let savedRecords = new Map<string, SavedSession>()
    let storageAvailable = true
    let storageQueue: Promise<void> = Promise.resolve()
    let pendingWrites = 0

    function enqueueStorage(task: () => Promise<void>): Promise<void> {
        const next = storageQueue.then(task, task)
        storageQueue = next.catch(() => undefined)
        return next
    }

    function handleStorageFailure(error: unknown): void {
        console.warn('[拼图] 本地存档不可用', error)
        if (!storageAvailable) {
            return
        }
        storageAvailable = false
        saveState.value = 'unavailable'
        options.showToast('自动保存不可用，当前拼图仍可继续')
    }

    function persistNow(): Promise<void> {
        if (!storageAvailable) {
            saveState.value = 'unavailable'
            return Promise.resolve()
        }
        const session = options.buildSession()
        if (!session) {
            return Promise.resolve()
        }
        pendingWrites += 1
        saveState.value = 'saving'
        return enqueueStorage(async () => {
            try {
                await writeSession(session)
                savedRecords.set(session.id, session)
            } catch (error) {
                handleStorageFailure(error)
            } finally {
                pendingWrites = Math.max(0, pendingWrites - 1)
                if (pendingWrites === 0 && storageAvailable) {
                    saveState.value = 'saved'
                }
            }
        })
    }

    function revokeSummaries(summaries: SavedSummary[]): void {
        for (const summary of summaries) {
            if (summary.ownsThumbnailUrl) {
                URL.revokeObjectURL(summary.thumbnailUrl)
            }
        }
    }

    function replaceSessions(sessions: SavedSession[], notifyInvalid: boolean, invalid: number): void {
        revokeSummaries(savedSummaries.value)
        savedRecords = new Map()
        const summaries: SavedSummary[] = []
        for (const session of sessions) {
            savedRecords.set(session.id, session)
            const summary = createSavedSummary(session)
            if (summary) {
                summaries.push(summary)
            }
        }
        summaries.sort((a, b) => b.updatedAt - a.updatedAt)
        savedSummaries.value = summaries
        if (notifyInvalid && invalid > 0) {
            options.showToast(`有 ${invalid} 个暂存无法读取，已忽略`)
        }
    }

    async function restoreSavedSummaries(): Promise<void> {
        if (!storageAvailable) {
            return
        }
        try {
            const result = await readSessions()
            replaceSessions(result.sessions, true, result.invalid)
        } catch (error) {
            handleStorageFailure(error)
        }
    }

    /** 切换到首页时重新读取，先等待队列里的最新写入完成。 */
    async function refreshSavedSummaries(): Promise<void> {
        if (!storageAvailable) {
            return
        }
        await storageQueue
        try {
            const result = await readSessions()
            replaceSessions(result.sessions, false, result.invalid)
        } catch (error) {
            handleStorageFailure(error)
        }
    }

    function getSavedRecord(id: string): SavedSession | null {
        return savedRecords.get(id) ?? null
    }

    /** 删除指定的一局；摘要先更新，再排队删除 IndexedDB 记录。 */
    async function removeSavedSession(id: string): Promise<void> {
        const removed = savedSummaries.value.find((summary) => summary.id === id)
        if (removed?.ownsThumbnailUrl) {
            URL.revokeObjectURL(removed.thumbnailUrl)
        }
        savedSummaries.value = savedSummaries.value.filter((summary) => summary.id !== id)
        savedRecords.delete(id)
        await enqueueStorage(async () => {
            try {
                await clearSession(id)
            } catch (error) {
                handleStorageFailure(error)
            }
        })
    }

    function dispose(): void {
        revokeSummaries(savedSummaries.value)
    }

    return {
        savedSummaries,
        saveState,
        persistNow,
        refreshSavedSummaries,
        restoreSavedSummaries,
        getSavedRecord,
        removeSavedSession,
        dispose,
    }
}
