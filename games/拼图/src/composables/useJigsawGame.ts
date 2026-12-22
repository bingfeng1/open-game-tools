import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { JigsawEngine } from '../jigsaw/engine'
import { chooseGrid } from '../jigsaw/grid'
import { describeError } from '../jigsaw/format'
import { loadPreset, loadSavedCustomImage, type LoadedImage } from '../jigsaw/image'
import { createBoardGeometry } from '../jigsaw/outline'
import { findPreset } from '../jigsaw/presets'
import { newSeed } from '../jigsaw/random'
import { PuzzleScene, type SceneAction } from '../jigsaw/scene'
import type { SavedSession } from '../jigsaw/storage'
import type { CompletionResult, Difficulty, EngineSnapshot, SavedGroup } from '../jigsaw/types'
import { useFeedback } from './useFeedback'
import { useGameTimer } from './useGameTimer'
import { usePuzzleImage } from './usePuzzleImage'
import { useSavedSession } from './useSavedSession'

type Screen = 'home' | 'setup' | 'play'

interface ActiveRuntime {
    engine: JigsawEngine
    image: LoadedImage
    targetCount: number
    cols: number
    rows: number
    seed: number
    difficulty: Difficulty
    scene: PuzzleScene | null
}

interface LaunchOptions {
    seed: number
    cols: number
    rows: number
    targetCount: number
    difficulty: Difficulty
    groups?: SavedGroup[]
    moves?: number
    hints?: number
    timer?: { started: boolean; elapsedMs: number }
}

interface GameComposableOptions {
    getCanvasHost: () => HTMLDivElement | null
}

/**
 * 拼图页面的总控：图片选择、页面流转、场景与引擎生命周期、
 * 计时/存档联动。纯 UI 在 components/ 下，按职责拆开。
 */
export function useJigsawGame(options: GameComposableOptions) {
    const screen = ref<Screen>('home')
    const difficulty = ref<Difficulty>('easy')
    const gameInfo = shallowRef<EngineSnapshot | null>(null)
    const selectedGroupId = ref<number | null>(null)
    const complete = ref(false)
    const completion = ref<CompletionResult | null>(null)

    const {
        toast,
        confirmDialog,
        showToast,
        askConfirm,
        cancelConfirm: confirmCancel,
        acceptConfirm: confirmAccept,
        dispose: disposeFeedback,
    } = useFeedback()
    const timer = useGameTimer()
    const {
        elapsedMs,
        started: timerStarted,
        running: timerRunning,
        getElapsed,
        startClock,
        stopClock,
        beginFirstDrag,
        load: loadTimer,
        reset: resetTimer,
        setSaveTickHandler,
        dispose: disposeTimer,
    } = timer

    const imageState = usePuzzleImage({
        canChoose: () => screen.value === 'home',
        onLoaded: () => {
            complete.value = false
            completion.value = null
            gameInfo.value = null
            screen.value = 'setup'
        },
        onError: showToast,
    })
    const {
        setupImage,
        targetCount,
        loadingImage,
        loadingLabel,
        chooseFile,
        choosePreset,
        adoptImage,
        forgetImage,
        dispose: disposeImage,
    } = imageState

    let active: ActiveRuntime | null = null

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
            version: 2,
            difficulty: runtime.difficulty,
            image: imagePayload,
            targetCount: runtime.targetCount,
            cols: runtime.cols,
            rows: runtime.rows,
            seed: runtime.seed,
            groups: runtime.engine.serializeGroups(),
            timer: { started: timerStarted.value, elapsedMs: Math.max(0, Math.floor(getElapsed())) },
            moves: runtime.engine.moves,
            hints: runtime.engine.hints,
            updatedAt: Date.now(),
        }
    }

    const {
        savedSummary,
        saveState,
        persistNow,
        wipeSessionStorage,
        clearLoadedRecord,
        discardSavedRecord,
        restoreSavedSummary,
        takeSavedRecord,
        dispose: disposeSavedSession,
    } = useSavedSession({ buildSession: buildSavedSession, showToast })
    setSaveTickHandler(persistNow)

    function leaveSetupToHome(): void {
        if (loadingImage.value) {
            return
        }
        forgetImage()
        screen.value = 'home'
    }

    function handleStartFromSetup(): void {
        const image = setupImage.value
        if (!image || loadingImage.value) {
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
        void startNewGame(image, targetCount.value).catch((error) => showToast(describeError(error)))
    }

    async function startNewGame(image: LoadedImage, target: number): Promise<void> {
        const grid = chooseGrid(target, image.width, image.height)
        await launchRuntime(image, {
            seed: newSeed(),
            cols: grid.cols,
            rows: grid.rows,
            targetCount: grid.target,
            difficulty: difficulty.value,
        })
        persistNow()
    }

    async function launchRuntime(image: LoadedImage, launch: LaunchOptions): Promise<void> {
        stopClock()
        if (active?.scene) {
            active.scene.destroy()
        }
        active = null

        const board = createBoardGeometry({
            seed: launch.seed,
            cols: launch.cols,
            rows: launch.rows,
            width: image.width,
            height: image.height,
            difficulty: launch.difficulty,
        })
        const engine = launch.groups
            ? JigsawEngine.restore(
                  board,
                  launch.groups,
                  launch.moves ?? 0,
                  launch.hints ?? 0,
                  launch.difficulty,
              )
            : JigsawEngine.create(board, launch.seed, launch.difficulty)
        const runtime: ActiveRuntime = {
            engine,
            image,
            targetCount: launch.targetCount,
            cols: launch.cols,
            rows: launch.rows,
            seed: launch.seed,
            difficulty: launch.difficulty,
            scene: null,
        }
        active = runtime
        difficulty.value = launch.difficulty
        adoptImage(image, launch.targetCount)
        selectedGroupId.value = null
        complete.value = false
        completion.value = null
        confirmCancel()
        gameInfo.value = engine.snapshot()
        saveState.value = 'idle'
        screen.value = 'play'

        await nextTick()
        try {
            const host = options.getCanvasHost()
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

        loadTimer(launch.timer?.elapsedMs ?? 0, launch.timer?.started ?? false)
        if (engine.snapshot().complete) {
            finishGame(engine.snapshot())
        }
    }

    function handleSceneAction(action: SceneAction): void {
        const runtime = active
        if (!runtime) {
            return
        }
        if (action === 'drag-start') {
            beginFirstDrag()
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
                difficulty: runtime.difficulty,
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
        void doReshuffle().catch((error) => showToast(describeError(error)))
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
        void doBack().catch((error) => showToast(describeError(error)))
    }

    async function returnToSetup(runtime: ActiveRuntime): Promise<void> {
        stopClock()
        runtime.scene?.destroy()
        active = null
        adoptImage(runtime.image, runtime.targetCount)
        difficulty.value = runtime.difficulty
        gameInfo.value = null
        selectedGroupId.value = null
        complete.value = false
        completion.value = null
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
                difficulty: runtime.difficulty,
            })
            persistNow()
        } catch (error) {
            showToast(describeError(error))
        }
    }

    async function handleFinishToNewImage(): Promise<void> {
        stopClock()
        active?.scene?.destroy()
        active = null
        forgetImage()
        clearPlayingState()
        screen.value = 'home'
        await wipeSessionStorage()
    }

    function clearPlayingState(): void {
        complete.value = false
        completion.value = null
        gameInfo.value = null
        selectedGroupId.value = null
        resetTimer()
        saveState.value = 'idle'
    }

    async function handleContinue(): Promise<void> {
        const record = takeSavedRecord()
        if (!record || loadingImage.value) {
            return
        }
        loadingImage.value = true
        loadingLabel.value = '正在继续上次拼图…'
        try {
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
            adoptImage(image, record.targetCount)
            await launchRuntime(image, {
                seed: record.seed,
                cols: record.cols,
                rows: record.rows,
                targetCount: record.targetCount,
                difficulty: record.difficulty,
                groups: record.groups,
                moves: record.moves,
                hints: record.hints,
                timer: record.timer,
            })
            clearLoadedRecord()
            persistNow()
        } catch (error) {
            clearLoadedRecord()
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
            if (timerRunning.value) {
                stopClock()
                persistNow()
            }
            return
        }
        if (active && timerStarted.value && !complete.value) {
            startClock()
        }
    }

    onMounted(() => {
        document.addEventListener('visibilitychange', handleVisibilityChange)
        void restoreSavedSummary()
    })

    onBeforeUnmount(() => {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        disposeTimer()
        disposeFeedback()
        active?.scene?.destroy()
        active = null
        disposeImage()
        disposeSavedSession()
    })

    return {
        screen,
        setupImage,
        targetCount,
        difficulty,
        loadingImage,
        loadingLabel,
        savedSummary,
        gameInfo,
        elapsedMs,
        saveState,
        toast,
        confirmDialog,
        complete,
        completion,
        chooseFile,
        choosePreset,
        leaveSetupToHome,
        handleStartFromSetup,
        handleContinue,
        handleBackToSetup,
        handleReshuffle,
        handleReplay,
        handleFinishToNewImage,
        handleHint,
        zoomIn,
        zoomOut,
        fitAllPieces,
        confirmCancel,
        confirmAccept,
    }
}
