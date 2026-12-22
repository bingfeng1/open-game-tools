<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { chooseGrid, MAX_PIECES, MIN_PIECES, recommendTarget } from './jigsaw/grid'
import { createBoardGeometry } from './jigsaw/outline'
import { JigsawEngine } from './jigsaw/engine'
import { PuzzleScene, type SceneAction } from './jigsaw/scene'
import {
    loadCustomFile,
    loadPreset,
    loadSavedCustomImage,
    releaseImagePreview,
    type LoadedImage,
} from './jigsaw/image'
import { findPreset, PRESETS, type PresetDefinition } from './jigsaw/presets'
import { newSeed } from './jigsaw/random'
import { clearSession, readSession, writeSession, type SavedSession } from './jigsaw/storage'
import type { EngineSnapshot, SavedGroup } from './jigsaw/types'

type Screen = 'home' | 'setup' | 'play'
type SaveState = 'idle' | 'saving' | 'saved' | 'unavailable'

interface ActiveRuntime {
    engine: JigsawEngine
    image: LoadedImage
    targetCount: number
    cols: number
    rows: number
    seed: number
    scene: PuzzleScene | null
}

interface SavedSummary {
    title: string
    thumbnailUrl: string
    ownsThumbnailUrl: boolean
    total: number
    progress: number
    elapsedMs: number
}

interface CompletionResult {
    elapsedMs: number
    moves: number
    hints: number
    total: number
    cols: number
    rows: number
}

interface ConfirmDialogState {
    title: string
    message: string
    confirmLabel: string
    cancelLabel: string
    onConfirm: () => void | Promise<void>
}

interface LaunchOptions {
    seed: number
    cols: number
    rows: number
    targetCount: number
    groups?: SavedGroup[]
    moves?: number
    hints?: number
    timer?: { started: boolean; elapsedMs: number }
}

interface ToastState {
    id: number
    message: string
}

const screen = ref<Screen>('home')
const setupImage = shallowRef<LoadedImage | null>(null)
const targetCount = ref(48)
const loadingImage = ref(false)
const loadingLabel = ref('')
const savedSummary = ref<SavedSummary | null>(null)
const gameInfo = shallowRef<EngineSnapshot | null>(null)
const selectedGroupId = ref<number | null>(null)
const elapsedMs = ref(0)
const saveState = ref<SaveState>('idle')
const showOriginal = ref(false)
const complete = ref(false)
const completion = ref<CompletionResult | null>(null)
const confirmDialog = ref<ConfirmDialogState | null>(null)
const toast = ref<ToastState | null>(null)
const canvasHost = ref<HTMLDivElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const setupGrid = computed(() =>
    setupImage.value ? chooseGrid(targetCount.value, setupImage.value.width, setupImage.value.height) : null,
)
const recommendedCount = computed(() =>
    setupImage.value ? recommendTarget(setupImage.value.originalWidth, setupImage.value.originalHeight) : 48,
)
const gameTitle = computed(() => setupImage.value?.title ?? '拼图')
const progressPercent = computed(() => Math.round((gameInfo.value?.progress ?? 0) * 100))
const timerText = computed(() => formatTime(elapsedMs.value))
const saveLabel = computed(() => {
    if (saveState.value === 'saving') {
        return '正在保存…'
    }
    if (saveState.value === 'saved') {
        return '已在本地保存'
    }
    if (saveState.value === 'unavailable') {
        return '自动保存不可用'
    }
    return ''
})
const gridExplanation = computed(() => {
    const grid = setupGrid.value
    if (!grid) {
        return ''
    }
    if (grid.count === targetCount.value) {
        return `已按画面比例分成 ${grid.cols} 列 × ${grid.rows} 行，每块接近正方形。`
    }
    return `目标 ${targetCount.value} 片；为了保持比例和匀称的块形，最近的实际网格是 ${grid.cols} × ${grid.rows}，共 ${grid.count} 片。`
})

let active: ActiveRuntime | null = null
let savedRecord: SavedSession | null = null
let storageAvailable = true
let storageQueue: Promise<void> = Promise.resolve()
let storageEpoch = 0
let toastTimer: number | undefined
let timerStarted = false
let timerRunning = false
let accumulatedMs = 0
let segmentStart = 0
let tickHandle: number | undefined
let lastSaveBucket = -1

function formatTime(milliseconds: number): string {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : '刚才没有成功，请再试一次'
}

function showToast(message: string): void {
    if (toastTimer !== undefined) {
        window.clearTimeout(toastTimer)
    }
    toast.value = { id: Date.now(), message }
    toastTimer = window.setTimeout(() => {
        toast.value = null
        toastTimer = undefined
    }, 3400)
}

function askConfirm(dialog: ConfirmDialogState): void {
    confirmDialog.value = dialog
}

function cancelConfirm(): void {
    confirmDialog.value = null
}

async function acceptConfirm(): Promise<void> {
    const dialog = confirmDialog.value
    if (!dialog) {
        return
    }
    confirmDialog.value = null
    try {
        await dialog.onConfirm()
    } catch (error) {
        showToast(errorMessage(error))
    }
}

function clampTarget(value: number): number {
    return Math.min(MAX_PIECES, Math.max(MIN_PIECES, Math.round(value)))
}

function openFilePicker(): void {
    if (loadingImage.value) {
        return
    }
    fileInput.value?.click()
}

async function handleFileInput(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) {
        await chooseFile(file)
    }
}

async function chooseFile(file: File): Promise<void> {
    if (loadingImage.value || screen.value !== 'home') {
        return
    }
    loadingImage.value = true
    loadingLabel.value = '正在读取图片…'
    try {
        const image = await loadCustomFile(file)
        enterSetup(image)
    } catch (error) {
        showToast(errorMessage(error))
    } finally {
        loadingImage.value = false
        loadingLabel.value = ''
    }
}

async function choosePreset(preset: PresetDefinition): Promise<void> {
    if (loadingImage.value || screen.value !== 'home') {
        return
    }
    loadingImage.value = true
    loadingLabel.value = `正在打开「${preset.title}」…`
    try {
        const image = await loadPreset(preset)
        enterSetup(image)
    } catch (error) {
        showToast(errorMessage(error))
    } finally {
        loadingImage.value = false
        loadingLabel.value = ''
    }
}

function enterSetup(image: LoadedImage): void {
    const previous = setupImage.value
    if (previous && previous !== image) {
        releaseImagePreview(previous)
    }
    setupImage.value = image
    targetCount.value = clampTarget(recommendTarget(image.originalWidth, image.originalHeight))
    complete.value = false
    completion.value = null
    gameInfo.value = null
    screen.value = 'setup'
}

function leaveSetupToHome(): void {
    if (loadingImage.value) {
        return
    }
    const image = setupImage.value
    setupImage.value = null
    releaseImagePreview(image)
    screen.value = 'home'
}

function onRangeInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(value)) {
        targetCount.value = clampTarget(value)
    }
}

function onNumberCommit(event: Event): void {
    const input = event.target as HTMLInputElement
    const value = Number(input.value)
    targetCount.value = Number.isFinite(value) ? clampTarget(value) : targetCount.value
    input.value = String(targetCount.value)
}

function restoreRecommendedCount(): void {
    targetCount.value = recommendedCount.value
}

function handleRootDrop(event: DragEvent): void {
    if (screen.value !== 'home' || loadingImage.value) {
        return
    }
    const file = event.dataTransfer?.files?.[0]
    if (file) {
        void chooseFile(file)
    }
}

function handleStartFromSetup(): void {
    const image = setupImage.value
    if (!image || !setupGrid.value || loadingImage.value) {
        return
    }
    if (savedSummary.value) {
        askConfirm({
            title: '开始新的拼图？',
            message: '开始新拼图会替换上次未完成的进度。',
            confirmLabel: '开始新拼图',
            cancelLabel: '再想想',
            onConfirm: async () => {
                await discardSavedRecord()
                await startNewGame(image, targetCount.value)
            },
        })
        return
    }
    void startNewGame(image, targetCount.value).catch((error) => showToast(errorMessage(error)))
}

async function startNewGame(image: LoadedImage, target: number): Promise<void> {
    const grid = chooseGrid(target, image.width, image.height)
    await launchRuntime(image, {
        seed: newSeed(),
        cols: grid.cols,
        rows: grid.rows,
        targetCount: grid.target,
    })
    persistNow()
}

async function launchRuntime(image: LoadedImage, options: LaunchOptions): Promise<void> {
    stopClock()
    if (active?.scene) {
        active.scene.destroy()
    }
    active = null

    const board = createBoardGeometry({
        seed: options.seed,
        cols: options.cols,
        rows: options.rows,
        width: image.width,
        height: image.height,
    })
    const engine = options.groups
        ? JigsawEngine.restore(board, options.groups, options.moves ?? 0, options.hints ?? 0)
        : JigsawEngine.create(board, options.seed)
    const runtime: ActiveRuntime = {
        engine,
        image,
        targetCount: options.targetCount,
        cols: options.cols,
        rows: options.rows,
        seed: options.seed,
        scene: null,
    }
    active = runtime
    setupImage.value = image
    selectedGroupId.value = null
    showOriginal.value = false
    complete.value = false
    completion.value = null
    confirmDialog.value = null
    gameInfo.value = engine.snapshot()
    elapsedMs.value = Math.max(0, Math.floor(options.timer?.elapsedMs ?? 0))
    saveState.value = 'idle'
    screen.value = 'play'

    await nextTick()
    try {
        const host = canvasHost.value
        if (!host) {
            throw new Error('拼图桌还没有准备好')
        }
        runtime.scene = new PuzzleScene(host, engine, image.canvas, {
            onSelect: (groupId) => {
                selectedGroupId.value = groupId
            },
            onAction: (action) => {
                handleSceneAction(action)
            },
        })
    } catch (error) {
        stopClock()
        active = null
        gameInfo.value = null
        screen.value = setupImage.value ? 'setup' : 'home'
        throw error
    }

    timerStarted = options.timer?.started ?? false
    accumulatedMs = Math.max(0, options.timer?.elapsedMs ?? 0)
    timerRunning = false
    segmentStart = 0
    lastSaveBucket = Math.floor(accumulatedMs / 5000)
    elapsedMs.value = Math.floor(accumulatedMs)
    if (timerStarted) {
        startClock()
    }
    if (engine.snapshot().complete) {
        finishGame(engine.snapshot())
    }
}

function getElapsed(): number {
    return accumulatedMs + (timerRunning ? performance.now() - segmentStart : 0)
}

function syncElapsed(): void {
    elapsedMs.value = Math.max(0, Math.floor(getElapsed()))
}

function startClock(): void {
    if (timerRunning || !active || document.hidden) {
        return
    }
    timerRunning = true
    segmentStart = performance.now()
    syncElapsed()
    if (tickHandle === undefined) {
        tickHandle = window.setInterval(tickClock, 250)
    }
}

function stopClock(): void {
    if (timerRunning) {
        accumulatedMs += performance.now() - segmentStart
        timerRunning = false
    }
    if (tickHandle !== undefined) {
        window.clearInterval(tickHandle)
        tickHandle = undefined
    }
    elapsedMs.value = Math.max(0, Math.floor(accumulatedMs))
}

function tickClock(): void {
    if (!active || !timerRunning) {
        return
    }
    syncElapsed()
    const bucket = Math.floor(getElapsed() / 5000)
    if (bucket !== lastSaveBucket) {
        lastSaveBucket = bucket
        persistNow()
    }
}

function handleSceneAction(action: SceneAction): void {
    const runtime = active
    if (!runtime) {
        return
    }
    if (action === 'drag-start') {
        if (!timerStarted) {
            timerStarted = true
            startClock()
        }
        return
    }
    const snapshot = runtime.engine.snapshot()
    gameInfo.value = snapshot
    if (snapshot.complete) {
        finishGame(snapshot)
        return
    }
    persistNow()
}

function finishGame(snapshot: EngineSnapshot): void {
    const runtime = active
    if (!runtime) {
        return
    }
    const finalMs = Math.max(0, Math.floor(getElapsed()))
    stopClock()
    elapsedMs.value = finalMs
    completion.value = {
        elapsedMs: finalMs,
        moves: snapshot.moves,
        hints: snapshot.hints,
        total: snapshot.total,
        cols: runtime.cols,
        rows: runtime.rows,
    }
    complete.value = true
    selectedGroupId.value = null
    saveState.value = 'idle'
    void wipeSessionStorage()
}

function handleHint(): void {
    const runtime = active
    if (!runtime?.scene || complete.value) {
        return
    }
    const pair = runtime.engine.chooseHintPair(selectedGroupId.value)
    if (!pair) {
        showToast('已经没有可提示的相邻拼块了')
        return
    }
    if (!runtime.scene.flashHint(pair)) {
        return
    }
    runtime.engine.registerHint()
    gameInfo.value = runtime.engine.snapshot()
    persistNow()
}

function zoomIn(): void {
    active?.scene?.zoomBy(1.2)
}

function zoomOut(): void {
    active?.scene?.zoomBy(1 / 1.2)
}

function fitAllPieces(): void {
    active?.scene?.fitAll()
}

function handleReshuffle(): void {
    const runtime = active
    if (!runtime || complete.value) {
        return
    }
    const snapshot = runtime.engine.snapshot()
    const doReshuffle = async (): Promise<void> => {
        await launchRuntime(runtime.image, {
            seed: newSeed(),
            cols: runtime.cols,
            rows: runtime.rows,
            targetCount: runtime.targetCount,
        })
        persistNow()
    }
    if (snapshot.connected > 0 || snapshot.moves > 0) {
        askConfirm({
            title: '重新打散这一局？',
            message: '当前已接合的拼块、计时、步数和提示次数都会清零，轮廓与散落位置也会重新生成。',
            confirmLabel: '重新打散',
            cancelLabel: '继续拼',
            onConfirm: doReshuffle,
        })
        return
    }
    void doReshuffle().catch((error) => showToast(errorMessage(error)))
}

function handleBackToSetup(): void {
    const runtime = active
    if (!runtime || complete.value) {
        return
    }
    const doBack = async (): Promise<void> => {
        await returnToSetup(runtime)
    }
    const snapshot = runtime.engine.snapshot()
    if (snapshot.connected > 0 || snapshot.moves > 0) {
        askConfirm({
            title: '收起这一局？',
            message: '回到设置后，这一局未完成的进度会被清除；同一张图片也会从设置页重新开始。',
            confirmLabel: '返回设置',
            cancelLabel: '继续拼',
            onConfirm: doBack,
        })
        return
    }
    void doBack().catch((error) => showToast(errorMessage(error)))
}

async function returnToSetup(runtime: ActiveRuntime): Promise<void> {
    stopClock()
    runtime.scene?.destroy()
    active = null
    setupImage.value = runtime.image
    targetCount.value = runtime.targetCount
    gameInfo.value = null
    selectedGroupId.value = null
    complete.value = false
    completion.value = null
    showOriginal.value = false
    elapsedMs.value = 0
    saveState.value = 'idle'
    screen.value = 'setup'
    await wipeSessionStorage()
}

async function handleReplay(): Promise<void> {
    const runtime = active
    if (!runtime) {
        return
    }
    try {
        await launchRuntime(runtime.image, {
            seed: newSeed(),
            cols: runtime.cols,
            rows: runtime.rows,
            targetCount: runtime.targetCount,
        })
        persistNow()
    } catch (error) {
        showToast(errorMessage(error))
    }
}

async function handleFinishToNewImage(): Promise<void> {
    const image = active?.image ?? setupImage.value
    stopClock()
    active?.scene?.destroy()
    active = null
    setupImage.value = null
    releaseImagePreview(image)
    clearPlayingState()
    screen.value = 'home'
    await wipeSessionStorage()
}

function clearPlayingState(): void {
    complete.value = false
    completion.value = null
    gameInfo.value = null
    selectedGroupId.value = null
    showOriginal.value = false
    elapsedMs.value = 0
    saveState.value = 'idle'
}

function buildSavedSession(): SavedSession | null {
    const runtime = active
    if (!runtime) {
        return null
    }
    const image = runtime.image
    const imagePayload: SavedSession['image'] | null =
        image.kind === 'preset' && image.presetId
            ? { kind: 'preset', presetId: image.presetId }
            : image.blob
              ? { kind: 'custom', blob: image.blob, name: image.title }
              : null
    if (!imagePayload) {
        return null
    }
    return {
        version: 1,
        image: imagePayload,
        targetCount: runtime.targetCount,
        cols: runtime.cols,
        rows: runtime.rows,
        seed: runtime.seed,
        groups: runtime.engine.serializeGroups(),
        timer: { started: timerStarted, elapsedMs: Math.max(0, Math.floor(getElapsed())) },
        moves: runtime.engine.moves,
        hints: runtime.engine.hints,
        updatedAt: Date.now(),
    }
}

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
    showToast('自动保存不可用，当前拼图仍可继续')
}

function persistNow(): void {
    if (!active) {
        return
    }
    if (!storageAvailable) {
        saveState.value = 'unavailable'
        return
    }
    const session = buildSavedSession()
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

async function discardSavedRecord(): Promise<void> {
    forgetSavedSummary()
    savedRecord = null
    await wipeSessionStorage()
}

function isSessionCompatible(session: SavedSession): boolean {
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
        for (const pieceId of group.pieceIds) {
            if (pieceId >= total || seen.has(pieceId)) {
                return false
            }
            seen.add(pieceId)
        }
    }
    return seen.size === total
}

function makeSavedSummary(session: SavedSession): SavedSummary | null {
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
        title,
        thumbnailUrl,
        ownsThumbnailUrl,
        total,
        progress: total <= 1 ? 1 : (total - session.groups.length) / (total - 1),
        elapsedMs: session.timer.elapsedMs,
    }
}

async function restoreSavedSummary(): Promise<void> {
    try {
        const result = await readSession()
        if (result.invalid) {
            await wipeSessionStorage()
            showToast('上次的进度已经损坏，已为你清理')
            return
        }
        if (!result.session) {
            return
        }
        const summary = makeSavedSummary(result.session)
        if (!summary) {
            await wipeSessionStorage()
            showToast('上次的进度无法读取，已为你清理')
            return
        }
        savedRecord = result.session
        savedSummary.value = summary
    } catch (error) {
        handleStorageFailure(error)
    }
}

async function handleContinue(): Promise<void> {
    const record = savedRecord
    if (!record || loadingImage.value) {
        return
    }
    loadingImage.value = true
    loadingLabel.value = '正在继续上次拼图…'
    try {
        if (!isSessionCompatible(record)) {
            throw new Error('上次的存档无法继续')
        }
        let image: LoadedImage
        if (record.image.kind === 'preset') {
            const preset = findPreset(record.image.presetId)
            if (!preset) {
                throw new Error('预设图片不存在')
            }
            image = await loadPreset(preset)
        } else {
            image = await loadSavedCustomImage(record.image.blob, record.image.name)
        }
        const previous = setupImage.value
        if (previous && previous !== image) {
            releaseImagePreview(previous)
        }
        setupImage.value = image
        targetCount.value = record.targetCount
        await launchRuntime(image, {
            seed: record.seed,
            cols: record.cols,
            rows: record.rows,
            targetCount: record.targetCount,
            groups: record.groups,
            moves: record.moves,
            hints: record.hints,
            timer: record.timer,
        })
        forgetSavedSummary()
        savedRecord = null
        persistNow()
    } catch (error) {
        forgetSavedSummary()
        savedRecord = null
        await wipeSessionStorage()
        showToast('上次的拼图无法继续，已为你清理存档')
        console.warn('[拼图] 恢复失败', error)
    } finally {
        loadingImage.value = false
        loadingLabel.value = ''
    }
}

function handleVisibilityChange(): void {
    if (document.hidden) {
        if (timerRunning) {
            stopClock()
            persistNow()
        }
        return
    }
    if (active && timerStarted && !complete.value) {
        startClock()
    }
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') {
        return
    }
    if (confirmDialog.value) {
        cancelConfirm()
    } else if (showOriginal.value) {
        showOriginal.value = false
    }
}

onMounted(() => {
    window.addEventListener('keydown', handleKeydown)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    void restoreSavedSummary()
})

onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleKeydown)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    if (toastTimer !== undefined) {
        window.clearTimeout(toastTimer)
    }
    stopClock()
    active?.scene?.destroy()
    active = null
    releaseImagePreview(setupImage.value)
    forgetSavedSummary()
})
</script>

<template>
    <div class="app-shell" @dragover.prevent @drop.prevent="handleRootDrop">
        <svg class="svg-defs" aria-hidden="true">
            <symbol id="i-arrow-right" viewBox="0 0 24 24">
                <path d="M4 12h15" />
                <path d="m13 6 6 6-6 6" />
            </symbol>
            <symbol id="i-arrow-left" viewBox="0 0 24 24">
                <path d="M20 12H5" />
                <path d="m11 18-6-6 6-6" />
            </symbol>
            <symbol id="i-image" viewBox="0 0 24 24">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <circle cx="8.5" cy="9" r="1.5" />
                <path d="m21 15-5-5-8 8" />
            </symbol>
            <symbol id="i-eye" viewBox="0 0 24 24">
                <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
                <circle cx="12" cy="12" r="2.7" />
            </symbol>
            <symbol id="i-bulb" viewBox="0 0 24 24">
                <path d="M9 18h6" />
                <path d="M10 21h4" />
                <path d="M8.2 14.5a6 6 0 1 1 7.6 0c-.7.5-1.1 1.2-1.1 2h-5.4c0-.8-.4-1.5-1.1-2Z" />
            </symbol>
            <symbol id="i-shuffle" viewBox="0 0 24 24">
                <path d="M3 7h2.7c3.8 0 5 10 8.8 10H20" />
                <path d="M3 17h2.7c1.5 0 2.7-1.4 3.7-3.1" />
                <path d="M14 7h6" />
                <path d="m17 4 3 3-3 3" />
                <path d="m17 14 3 3-3 3" />
            </symbol>
            <symbol id="i-fit" viewBox="0 0 24 24">
                <path d="M9 4H4v5" />
                <path d="M15 4h5v5" />
                <path d="M9 20H4v-5" />
                <path d="M15 20h5v-5" />
            </symbol>
            <symbol id="i-clock" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3.3 2" />
            </symbol>
            <symbol id="i-plus" viewBox="0 0 24 24">
                <path d="M12 5v14M5 12h14" />
            </symbol>
            <symbol id="i-minus" viewBox="0 0 24 24">
                <path d="M5 12h14" />
            </symbol>
            <symbol id="i-close" viewBox="0 0 24 24">
                <path d="m6 6 12 12M18 6 6 18" />
            </symbol>
            <symbol id="i-spark" viewBox="0 0 24 24">
                <path d="M12 3c.5 4.4 2.1 6 6.5 6.5-4.4.5-6 2.1-6.5 6.5-.5-4.4-2.1-6-6.5-6.5C9.9 9 11.5 7.4 12 3Z" />
                <path d="M19 16c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5Z" />
            </symbol>
        </svg>

        <Transition name="toast">
            <div v-if="toast" :key="toast.id" class="toast" role="status">{{ toast.message }}</div>
        </Transition>

        <section v-if="screen === 'home'" class="page home-page" aria-labelledby="home-title">
            <header class="site-header">
                <div class="brand-lockup">
                    <span class="brand-seal" aria-hidden="true">拼</span>
                    <span class="brand-text">
                        <strong>拼图</strong>
                        <small>PUZZLE &amp; SLOW TIME</small>
                    </span>
                </div>
                <span class="header-note">一块一块，把画面带回来</span>
            </header>

            <div class="home-main">
                <button
                    v-if="savedSummary"
                    class="continue-card"
                    type="button"
                    :disabled="loadingImage"
                    @click="handleContinue"
                >
                    <span class="continue-thumb">
                        <img :src="savedSummary.thumbnailUrl" alt="" draggable="false" />
                    </span>
                    <span class="continue-copy">
                        <small>上次还没拼完</small>
                        <strong>{{ savedSummary.title }}</strong>
                        <span>
                            {{ savedSummary.total }} 片 · 完成 {{ Math.round(savedSummary.progress * 100) }}% · 用时
                            {{ formatTime(savedSummary.elapsedMs) }}
                        </span>
                    </span>
                    <span class="continue-action">
                        继续拼图
                        <svg class="icon"><use href="#i-arrow-right" /></svg>
                    </span>
                </button>

                <div class="hero-grid">
                    <div class="hero-copy">
                        <p class="eyebrow"><span></span>A QUIET LITTLE PUZZLE</p>
                        <h1 id="home-title">
                            把喜欢的画面，<br />
                            <em>一块一块</em>拼回来。
                        </h1>
                        <p class="hero-lead">
                            上传一张图片，按它的比例裁成拼图。每一块都有真实的凸耳与凹槽，慢慢地，把风景拼完整。
                        </p>

                        <button class="upload-zone" type="button" :disabled="loadingImage" @click="openFilePicker">
                            <span class="upload-icon">
                                <svg class="icon"><use href="#i-image" /></svg>
                                <i><svg class="icon"><use href="#i-plus" /></svg></i>
                            </span>
                            <span class="upload-copy">
                                <strong>选择一张图片</strong>
                                <small>或把图片拖到这里 · JPG / PNG / WebP · 不超过 30 MB</small>
                            </span>
                            <svg class="icon upload-arrow"><use href="#i-arrow-right" /></svg>
                        </button>

                        <div class="feature-row" aria-label="特点">
                            <span><i class="feature-dot"></i>只在本地处理</span>
                            <span><i class="feature-dot"></i>6–300 片</span>
                            <span><i class="feature-dot"></i>真实咬合轮廓</span>
                        </div>
                    </div>

                    <aside class="preset-column" aria-label="内置预设">
                        <div class="section-mini">
                            <span>试一试</span>
                            <small>或者，从一张开始</small>
                        </div>
                        <div class="preset-list">
                            <button
                                v-for="(preset, index) in PRESETS"
                                :key="preset.id"
                                class="preset-card"
                                type="button"
                                :disabled="loadingImage"
                                @click="choosePreset(preset)"
                            >
                                <img :src="preset.url" :alt="preset.title" draggable="false" />
                                <span class="preset-shade"></span>
                                <span class="preset-number">0{{ index + 1 }}</span>
                                <span class="preset-caption">
                                    <small>{{ preset.subtitle }}</small>
                                    <strong>{{ preset.title }}</strong>
                                </span>
                                <span class="preset-go"><svg class="icon"><use href="#i-arrow-right" /></svg></span>
                            </button>
                        </div>
                    </aside>
                </div>
            </div>

            <footer class="home-footer">
                <span>OPEN GAME TOOLS</span>
                <span>所有裁切与拼合，都在这台电脑上完成。</span>
            </footer>
            <input
                ref="fileInput"
                class="visually-hidden"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                @change="handleFileInput"
            />
        </section>

        <section v-else-if="screen === 'setup' && setupImage && setupGrid" class="page setup-page">
            <header class="setup-header">
                <button class="text-back" type="button" @click="leaveSetupToHome">
                    <svg class="icon"><use href="#i-arrow-left" /></svg>
                    换一张图
                </button>
                <div class="brand-lockup brand-lockup--small">
                    <span class="brand-seal" aria-hidden="true">拼</span>
                    <span class="brand-text"><strong>拼图</strong></span>
                </div>
            </header>

            <div class="setup-main">
                <div class="setup-preview-area">
                    <div class="preview-label">
                        <span>选好的画面</span>
                        <span>{{ setupImage.width }} × {{ setupImage.height }}</span>
                    </div>
                    <div class="preview-matte">
                        <div
                            class="preview-frame"
                            :style="{
                                '--preview-cols': setupGrid.cols,
                                '--preview-rows': setupGrid.rows,
                            }"
                        >
                            <img :src="setupImage.previewUrl" :alt="setupImage.title" draggable="false" />
                            <span class="preview-grid" aria-hidden="true"></span>
                        </div>
                    </div>
                    <p class="preview-caption">
                        淡线是分块预览。开始后，每一块的边界会变成真正的凸耳和凹槽。
                    </p>
                </div>

                <div class="setup-panel">
                    <p class="eyebrow"><span></span>MAKE IT YOURS</p>
                    <h1>{{ setupImage.title }}</h1>
                    <p class="panel-lead">决定要拼多少片。片数越多，每一块越小，风景也藏得越深。</p>

                    <div class="count-control">
                        <div class="count-heading">
                            <span>目标片数</span>
                            <span class="count-big">{{ targetCount }}<small>片</small></span>
                        </div>
                        <input
                            class="target-range"
                            type="range"
                            :min="MIN_PIECES"
                            :max="MAX_PIECES"
                            step="1"
                            :value="targetCount"
                            aria-label="目标片数"
                            @input="onRangeInput"
                        />
                        <div class="range-ends"><span>轻一点 · 6</span><span>300 · 尽兴一点</span></div>
                        <div class="target-number-row">
                            <label for="target-number">也可以直接输入</label>
                            <span class="number-field">
                                <input
                                    id="target-number"
                                    type="number"
                                    inputmode="numeric"
                                    :min="MIN_PIECES"
                                    :max="MAX_PIECES"
                                    :value="targetCount"
                                    @change="onNumberCommit"
                                />
                                <span>片</span>
                            </span>
                        </div>
                    </div>

                    <div class="actual-grid-card">
                        <div class="actual-main">
                            <small>本局实际</small>
                            <strong>{{ setupGrid.count }}<span>片</span></strong>
                        </div>
                        <div class="actual-dims" aria-label="实际行列">
                            <span>{{ setupGrid.cols }} 列</span>
                            <i>×</i>
                            <span>{{ setupGrid.rows }} 行</span>
                        </div>
                    </div>
                    <p class="grid-explanation">{{ gridExplanation }}</p>

                    <div class="recommend-row">
                        <span>按这张图的分辨率，推荐 <strong>{{ recommendedCount }} 片</strong></span>
                        <button
                            class="text-action"
                            type="button"
                            :disabled="targetCount === recommendedCount"
                            @click="restoreRecommendedCount"
                        >
                            恢复推荐
                        </button>
                    </div>

                    <button class="primary-button" type="button" @click="handleStartFromSetup">
                        <span>开始拼图</span>
                        <svg class="icon"><use href="#i-arrow-right" /></svg>
                    </button>
                    <p v-if="savedSummary" class="overwrite-note">开始后会替换上次未完成的拼图。</p>
                </div>
            </div>
        </section>

        <section v-else-if="screen === 'play'" class="play-page" aria-label="拼图桌">
            <header class="play-bar">
                <div class="play-identity">
                    <button class="icon-button" type="button" title="返回设置" aria-label="返回设置" @click="handleBackToSetup">
                        <svg class="icon"><use href="#i-arrow-left" /></svg>
                    </button>
                    <div class="play-title">
                        <strong>{{ gameTitle }}</strong>
                        <span>{{ gameInfo?.total ?? 0 }} 片拼图</span>
                    </div>
                    <span class="save-chip" :class="{ 'save-chip--warning': saveState === 'unavailable' }">
                        <i></i>{{ saveLabel }}
                    </span>
                </div>

                <div class="progress-block">
                    <div class="progress-copy">
                        <span>拼合进度</span>
                        <strong>{{ progressPercent }}%</strong>
                    </div>
                    <div class="progress-track" role="progressbar" aria-label="拼合进度" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
                        <i :style="{ width: `${progressPercent}%` }"></i>
                    </div>
                </div>

                <div class="play-tools">
                    <span class="stat"><svg class="icon"><use href="#i-clock" /></svg></span>
                    <div class="stat-block">
                        <small>用时</small>
                        <strong>{{ timerText }}</strong>
                    </div>
                    <div class="stat-block stat-block--moves">
                        <small>步数</small>
                        <strong>{{ gameInfo?.moves ?? 0 }}</strong>
                    </div>
                    <span class="tool-divider"></span>
                    <button class="tool-button" type="button" title="提示一对相邻拼块" aria-label="提示一对相邻拼块" @click="handleHint">
                        <svg class="icon"><use href="#i-bulb" /></svg>
                        <span>提示</span>
                    </button>
                    <button class="tool-button" type="button" title="查看完整原图" aria-label="查看完整原图" @click="showOriginal = true">
                        <svg class="icon"><use href="#i-eye" /></svg>
                        <span>原图</span>
                    </button>
                    <button class="tool-button" type="button" title="重新打散这一局" aria-label="重新打散这一局" @click="handleReshuffle">
                        <svg class="icon"><use href="#i-shuffle" /></svg>
                        <span>重新打散</span>
                    </button>
                </div>
            </header>

            <div class="play-main">
                <div ref="canvasHost" class="puzzle-canvas-host"></div>
                <div class="play-tip">
                    <svg class="icon"><use href="#i-spark" /></svg>
                    <span>拖动拼块 · 正确相邻会自动吸合 · 拖空白处平移 · 滚轮缩放</span>
                </div>
                <div class="zoom-tools" aria-label="视图控制">
                    <button type="button" title="缩小" aria-label="缩小" @click="zoomOut">
                        <svg class="icon"><use href="#i-minus" /></svg>
                    </button>
                    <button type="button" title="放大" aria-label="放大" @click="zoomIn">
                        <svg class="icon"><use href="#i-plus" /></svg>
                    </button>
                    <span></span>
                    <button type="button" title="让全部拼块进入视野" aria-label="适应全部" @click="fitAllPieces">
                        <svg class="icon"><use href="#i-fit" /></svg>
                    </button>
                </div>
            </div>
        </section>

        <Transition name="fade">
            <div v-if="loadingImage" class="loading-overlay" role="status" aria-live="polite">
                <span class="spinner" aria-hidden="true"></span>
                <p>{{ loadingLabel }}</p>
            </div>
        </Transition>

        <Transition name="fade">
            <div
                v-if="showOriginal && setupImage"
                class="overlay original-overlay"
                role="dialog"
                aria-modal="true"
                aria-label="完整原图"
                @mousedown.self="showOriginal = false"
            >
                <div class="original-modal">
                    <button class="modal-close" type="button" aria-label="关闭原图" @click="showOriginal = false">
                        <svg class="icon"><use href="#i-close" /></svg>
                    </button>
                    <div class="original-heading">
                        <span>原图</span>
                        <strong>{{ setupImage.title }}</strong>
                    </div>
                    <img :src="setupImage.previewUrl" :alt="setupImage.title" draggable="false" />
                    <p>Esc 或点击空白处关闭</p>
                </div>
            </div>
        </Transition>

        <Transition name="fade">
            <div v-if="confirmDialog" class="overlay confirm-overlay" role="presentation" @mousedown.self="cancelConfirm">
                <div class="confirm-card" role="alertdialog" aria-modal="true" :aria-label="confirmDialog.title">
                    <span class="confirm-mark"><svg class="icon"><use href="#i-spark" /></svg></span>
                    <h2>{{ confirmDialog.title }}</h2>
                    <p>{{ confirmDialog.message }}</p>
                    <div class="confirm-actions">
                        <button class="secondary-button" type="button" @click="cancelConfirm">
                            {{ confirmDialog.cancelLabel }}
                        </button>
                        <button class="primary-button primary-button--compact" type="button" @click="acceptConfirm">
                            {{ confirmDialog.confirmLabel }}
                            <svg class="icon"><use href="#i-arrow-right" /></svg>
                        </button>
                    </div>
                </div>
            </div>
        </Transition>

        <Transition name="modal">
            <div v-if="complete && completion && setupImage" class="overlay result-overlay" role="dialog" aria-modal="true" aria-labelledby="complete-title">
                <div class="result-card">
                    <div class="result-copy">
                        <p class="eyebrow"><span></span>PUZZLE COMPLETE</p>
                        <h2 id="complete-title">拼回整幅画面。</h2>
                        <p>最后一块已经找到了它的位置。慢慢来，也挺好。</p>
                    </div>
                    <div class="result-photo">
                        <img :src="setupImage.previewUrl" :alt="setupImage.title" draggable="false" />
                    </div>
                    <div class="result-stats">
                        <div><small>用时</small><strong>{{ formatTime(completion.elapsedMs) }}</strong></div>
                        <div><small>拼块</small><strong>{{ completion.total }}<span>片</span></strong></div>
                        <div><small>步数</small><strong>{{ completion.moves }}</strong></div>
                        <div><small>提示</small><strong>{{ completion.hints }}<span>次</span></strong></div>
                    </div>
                    <div class="result-actions">
                        <button class="primary-button" type="button" @click="handleReplay">
                            再拼一次
                            <svg class="icon"><use href="#i-arrow-right" /></svg>
                        </button>
                        <button class="secondary-button" type="button" @click="handleFinishToNewImage">换一张图</button>
                    </div>
                </div>
            </div>
        </Transition>
    </div>
</template>
