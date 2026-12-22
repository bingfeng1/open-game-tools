import { ref } from 'vue'
import { createSavedSummary, type SavedSummary } from '../jigsaw/session'
import { clearSession, readSession, writeSession, type SavedSession } from '../jigsaw/storage'
import type { SaveState } from '../jigsaw/types'

interface SavedSessionOptions {
    buildSession: () => SavedSession | null
    showToast: (message: string) => void
}

/**
 * 自动保存队列、启动时恢复摘要、清理与存档失效降级。
 * 队列中的旧写入通过 epoch 作废，避免清除后被旧状态覆盖。
 */
export function useSavedSession(options: SavedSessionOptions) {
    const savedSummary = ref<SavedSummary | null>(null)
    const saveState = ref<SaveState>('idle')
    let savedRecord: SavedSession | null = null
    let storageAvailable = true
    let storageQueue: Promise<void> = Promise.resolve()
    let storageEpoch = 0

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

    function persistNow(): void {
        if (!storageAvailable) {
            saveState.value = 'unavailable'
            return
        }
        const session = options.buildSession()
        if (!session) {
            return
        }
        const epoch = storageEpoch
        saveState.value = 'saving'
        void enqueueStorage(async () => {
            if (epoch !== storageEpoch) {
                return
            }
            try {
                await writeSession(session)
                if (epoch === storageEpoch) {
                    saveState.value = 'saved'
                }
            } catch (error) {
                handleStorageFailure(error)
            }
        })
    }

    function wipeSessionStorage(): Promise<void> {
        storageEpoch += 1
        if (!storageAvailable) {
            return Promise.resolve()
        }
        return enqueueStorage(async () => {
            try {
                await clearSession()
            } catch (error) {
                handleStorageFailure(error)
            }
        })
    }

    function forgetSavedSummary(): void {
        const summary = savedSummary.value
        if (summary?.ownsThumbnailUrl) {
            URL.revokeObjectURL(summary.thumbnailUrl)
        }
        savedSummary.value = null
    }

    function clearLoadedRecord(): void {
        savedRecord = null
        forgetSavedSummary()
    }

    async function discardSavedRecord(): Promise<void> {
        clearLoadedRecord()
        await wipeSessionStorage()
    }

    async function restoreSavedSummary(): Promise<void> {
        try {
            const result = await readSession()
            if (result.invalid) {
                await wipeSessionStorage()
                options.showToast('上次的进度已经损坏，已为你清理')
                return
            }
            if (!result.session) {
                return
            }
            const summary = createSavedSummary(result.session)
            if (!summary) {
                await wipeSessionStorage()
                options.showToast('上次的进度无法读取，已为你清理')
                return
            }
            savedRecord = result.session
            savedSummary.value = summary
        } catch (error) {
            handleStorageFailure(error)
        }
    }

    function takeSavedRecord(): SavedSession | null {
        return savedRecord
    }

    function dispose(): void {
        forgetSavedSummary()
    }

    return {
        savedSummary,
        saveState,
        persistNow,
        wipeSessionStorage,
        forgetSavedSummary,
        clearLoadedRecord,
        discardSavedRecord,
        restoreSavedSummary,
        takeSavedRecord,
        dispose,
    }
}
