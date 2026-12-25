import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { JigsawEngine } from '../jigsaw/engine'
import { chooseGrid } from '../jigsaw/grid'
import { describeError } from '../jigsaw/format'
import { loadPreset, loadSavedCustomImage, type LoadedImage } from '../jigsaw/image'
import { buildMinimapGeometry } from '../jigsaw/minimap'
import { createBoardGeometry } from '../jigsaw/outline'
import { findPreset } from '../jigsaw/presets'
import { newSeed } from '../jigsaw/random'
import { createPieceNumbers } from '../jigsaw/liveNumbers'
import { migrateLegacyScatterLayout } from '../jigsaw/scatter'
import { MAX_SAVED_SESSIONS, newSessionId } from '../jigsaw/session'
import { PuzzleScene, type SceneAction } from '../jigsaw/scene'
import type { SavedSession } from '../jigsaw/storage'
import type { CompletionResult, Difficulty, EngineSnapshot, MinimapGeometry, PaneViewports, Point, PuzzleFrame, SavedGroup, ScatterOrientation, ScatterSide } from '../jigsaw/types'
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
    sessionId: string
    difficulty: Difficulty
    blindMode: boolean
    scene: PuzzleScene | null
}

interface LaunchOptions {
    seed: number
    cols: number
    rows: number
    targetCount: number
    sessionId: string
    difficulty: Difficulty
    blindMode?: boolean
    scatterSide?: ScatterSide
    scatterLayoutVersion?: number
    groups?: SavedGroup[]
    frames?: PuzzleFrame[]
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
    const minimapGeometry = shallowRef<MinimapGeometry | null>(null)
    const paneViewports = shallowRef<PaneViewports | null>(null)
    const autoResolveOverlaps = ref(false)
    const viewLocked = ref(false)
    const cornerLock = ref(true)
    const liveMode = ref(false)
    const referenceOpacity = ref(38)
    const edgeMarksVisible = ref(false)
    const blindMode = ref(false)
    const frameRenameDialog = ref<{ frameId: number; name: string } | null>(null)
    const canRotateSelected = computed(() => difficulty.value !== 'easy' && !complete.value && selectedGroupId.value !== null)
    const canFlipSelected = computed(
        () => difficulty.value === 'hell' && !complete.value && selectedGroupId.value !== null,
    )
    const trayIds = ref<string[]>(['tray-1'])
    const scatterSide = ref<ScatterSide>('bottom')
    const scatterOrientation = computed<ScatterOrientation>(() =>
        scatterSide.value === 'right' ? 'vertical' : 'horizontal',
    )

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
        canChoose: () => screen.value === 'home' || screen.value === 'setup',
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
        cropImage,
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
            version: 5,
            id: runtime.sessionId,
            difficulty: runtime.difficulty,
            blindMode: runtime.blindMode,
            trays: [...trayIds.value],
            scatterSide: scatterSide.value,
            scatterLayoutVersion: 2,
            image: imagePayload,
            targetCount: runtime.targetCount,
            cols: runtime.cols,
            rows: runtime.rows,
            seed: runtime.seed,
            groups: runtime.engine.serializeGroups(),
            frames: runtime.engine.serializeFrames(),
            timer: { started: timerStarted.value, elapsedMs: Math.max(0, Math.floor(getElapsed())) },
            moves: runtime.engine.moves,
            hints: runtime.engine.hints,
            updatedAt: Date.now(),
        }
    }

    const {
        savedSummaries,
        saveState,
        persistNow,
        refreshSavedSummaries,
        restoreSavedSummaries,
        getSavedRecord,
        removeSavedSession,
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
        if (savedSummaries.value.length >= MAX_SAVED_SESSIONS) {
            const oldest = savedSummaries.value[savedSummaries.value.length - 1]
            if (!oldest) {
                return
            }
            askConfirm({
                title: '暂存已满',
                message: `最多同时暂存 ${MAX_SAVED_SESSIONS} 局。移除最早暂存的「${oldest.title}」并开始新局吗？`,
                confirmLabel: '移除并开始',
                cancelLabel: '再想想',
                onConfirm: async () => {
                    await removeSavedSession(oldest.id)
                    await startNewGame(image, targetCount.value)
                },
            })
            return
        }
        void startNewGame(image, targetCount.value).catch((error) => showToast(describeError(error)))
    }

    async function startNewGame(image: LoadedImage, target: number): Promise<void> {
        const grid = chooseGrid(target, image.width, image.height)
        trayIds.value = ['tray-1']
        await launchRuntime(image, {
            seed: newSeed(),
            cols: grid.cols,
            rows: grid.rows,
            targetCount: grid.target,
            sessionId: newSessionId(),
            difficulty: difficulty.value,
            blindMode: blindMode.value,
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
        // 旧存档的待拼区世界坐标按旧边界生成；继续时先整体右移到新边界外再恢复，
        // 否则新留出的画框右侧缓冲区会把旧待拼区拼图误归到左上拼图板。
        const migrated =
            launch.groups && launch.scatterLayoutVersion !== 2
                ? migrateLegacyScatterLayout(board, launch.groups, launch.frames ?? [])
                : null
        const restoredGroups = migrated?.groups ?? launch.groups
        const restoredFrames = migrated?.frames ?? launch.frames
        const engine = restoredGroups
            ? JigsawEngine.restore(
                  board,
                  restoredGroups,
                  launch.moves ?? 0,
                  launch.hints ?? 0,
                  launch.difficulty,
                  restoredFrames ?? [],
              )
            : JigsawEngine.create(
                  board,
                  launch.seed,
                  launch.difficulty,
                  launch.scatterSide === 'right' ? 'vertical' : 'horizontal',
              )
        const runtime: ActiveRuntime = {
            engine,
            image,
            targetCount: launch.targetCount,
            cols: launch.cols,
            rows: launch.rows,
            seed: launch.seed,
            sessionId: launch.sessionId,
            difficulty: launch.difficulty,
            blindMode: launch.blindMode ?? false,
            scene: null,
        }
        active = runtime
        difficulty.value = launch.difficulty
        scatterSide.value = launch.scatterSide ?? 'bottom'
        minimapGeometry.value = null
        paneViewports.value = null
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
                onViewportChange: (viewports) => {
                    paneViewports.value = viewports
                },
                onFrameRenameRequest: (frameId, name) => {
                    frameRenameDialog.value = { frameId, name }
                },
                onFrameDeleteRequest: (frameId) => {
                    handleFrameDeleteRequest(frameId)
                },
                onFrameSpreadRequest: (frameId) => {
                    handleFrameSpread(frameId)
                },
            })
            runtime.scene.setReferenceOpacity(runtime.blindMode ? 0 : referenceOpacity.value / 100)
            runtime.scene.setEdgeMarksVisible(edgeMarksVisible.value)
            runtime.scene.setLeftViewLocked(viewLocked.value)
            runtime.scene.setCornerLock(cornerLock.value)
            runtime.scene.setPieceNumbering(createPieceNumbers(engine.board.pieces.length, launch.seed))
            runtime.scene.setLiveMode(liveMode.value)
            minimapGeometry.value = buildMinimapGeometry(engine.board, engine.groups, engine.frames)
            if (autoResolveOverlaps.value) {
                runtime.scene.enableAutoResolveOverlaps()
            }
        } catch (error) {
            stopClock()
            active = null
            gameInfo.value = null
            screen.value = setupImage.value ? 'setup' : 'home'
            throw error
        }

        loadTimer(launch.timer?.elapsedMs ?? 0, launch.timer?.started ?? false)
        if (engine.snapshot().complete && runtime.scene.isCompletionInBoard()) {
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
        minimapGeometry.value = buildMinimapGeometry(runtime.engine.board, runtime.engine.groups, runtime.engine.frames)
        if (snapshot.complete && runtime.scene?.isCompletionInBoard()) {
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
        void removeSavedSession(runtime.sessionId)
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
        active?.scene?.fitActivePane()
    }

    /** 分组标题栏里的独立按钮：只在当前分组框的成员之间移出重叠。 */
    function handleFrameSpread(frameId: number): void {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        const frame = runtime.engine.getFrame(frameId)
        if (!frame) {
            return
        }
        const frameName = frame.name
        const moved = runtime.scene.spreadFrameOverlaps(frameId)
        if (moved === null) {
            return
        }
        if (moved === 0) {
            showToast(`「${frameName}」内没有重叠的拼图`)
            return
        }
        showToast(`已将「${frameName}」内 ${moved} 组重叠的拼图移开`)
    }

    /** 顶栏的“自动整理”开关：开启瞬间先清理全场已有重叠，之后每次拖动只检查刚移动的拼图。 */
    function handleToggleAutoResolve(): void {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        if (autoResolveOverlaps.value) {
            autoResolveOverlaps.value = false
            runtime.scene.setAutoResolveOverlaps(false)
            showToast('已关闭自动整理')
            return
        }
        const moved = runtime.scene.enableAutoResolveOverlaps()
        if (moved === null) {
            return
        }
        autoResolveOverlaps.value = true
        if (moved > 0) {
            showToast(`已开启自动整理，并整理了 ${moved} 组重叠的拼图`)
        } else {
            showToast('已开启自动整理')
        }
    }

    /** “整理”按钮：把待拼区里散落的拼图重排紧凑；左下是横排，右侧是竖排。 */
    function handleArrangeScatter(): void {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        if (runtime.scene.isBusy) {
            showToast('正在整理拼图，请稍候')
            return
        }
        const count = runtime.scene.arrangeScatter(scatterOrientation.value)
        if (count === null) {
            return
        }
        if (count === 0) {
            showToast('待拼区里没有可整理的拼图')
            return
        }
        showToast(`已整理 ${count} 组散落拼图`)
    }

    /**
     * 互换按钮：待拼区与右侧分组区域互换位置（左下↔右侧）。
     * 切换后散落拼图自动按新方向重排（左下横排 / 右侧竖排），并重新适配各窗格视野。
     */
    async function handleSwapScatterSide(): Promise<void> {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        if (runtime.scene.isBusy) {
            showToast('正在整理拼图，请稍候')
            return
        }
        const next: ScatterSide = scatterSide.value === 'bottom' ? 'right' : 'bottom'
        scatterSide.value = next
        showToast(next === 'right' ? '待拼区已移到右侧，改为竖排' : '待拼区已移到左下角，改为横排')
        await nextTick()
        if (active !== runtime || !runtime.scene) {
            return
        }
        runtime.scene.relayoutPanes()
        runtime.scene.arrangeScatter(scatterOrientation.value)
        minimapGeometry.value = buildMinimapGeometry(runtime.engine.board, runtime.engine.groups, runtime.engine.frames)
        persistNow()
    }

    function handleSetReferenceOpacity(value: number): void {
        const runtime = active
        if (!runtime?.scene || complete.value || blindMode.value) {
            return
        }
        const clamped = Math.min(100, Math.max(0, Math.round(value)))
        referenceOpacity.value = clamped
        runtime.scene.setReferenceOpacity(clamped / 100)
    }

    function handleToggleEdgeMarks(): void {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        edgeMarksVisible.value = !edgeMarksVisible.value
        runtime.scene.setEdgeMarksVisible(edgeMarksVisible.value)
    }

    /** 锁定左上拼图区域的画面：锁定后该窗格只能缩放，不能用鼠标拖动平移。 */
    function handleToggleViewLock(): void {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        viewLocked.value = !viewLocked.value
        runtime.scene.setLeftViewLocked(viewLocked.value)
        showToast(viewLocked.value ? '已锁定左上拼图区域的画面，只能缩放' : '已解锁左上拼图区域的画面')
    }

    /** 开启后，正确就位到左上方画框的角块自动受保护；仅角块，不改变难度/完成规则。 */
    function handleToggleCornerLock(): void {
        const runtime = active
        if (!runtime?.scene) {
            return
        }
        cornerLock.value = !cornerLock.value
        runtime.scene.setCornerLock(cornerLock.value)
        showToast(
            cornerLock.value
                ? '已开启锁定角块：正确就位的角块会固定，连上的整组不会被误拖'
                : '已关闭锁定角块：角块可以重新拖动',
        )
    }

    /** 直播模式（本地）：只显示随机编号与查找框，不接入任何直播平台。 */
    function handleToggleLiveMode(): void {
        const runtime = active
        if (!runtime?.scene) {
            return
        }
        liveMode.value = !liveMode.value
        runtime.scene.setLiveMode(liveMode.value)
        showToast(liveMode.value ? '直播模式已开启：散落拼块显示随机编号' : '直播模式已关闭')
    }

    function handleFindPieceByNumber(number: number): void {
        const runtime = active
        if (!runtime?.scene) {
            return
        }
        const total = runtime.engine.board.pieces.length
        if (!Number.isInteger(number) || number < 1 || number > total) {
            showToast(`请输入 1–${total} 的编号`)
            return
        }
        if (!runtime.scene.focusPieceByNumber(number)) {
            showToast(`没有找到编号 ${number}`)
        }
    }

    /** 旋转当前选中的拼图组：右键/工具栏按钮/R 键共用；普通与困难模式可用。 */
    function handleRotateSelected(direction: 1 | -1): void {
        const runtime = active
        if (!runtime?.scene || complete.value || difficulty.value === 'easy' || selectedGroupId.value === null) {
            return
        }
        runtime.scene.rotateGroup(selectedGroupId.value, direction)
    }

    /** 翻转当前选中的拼图组（左右镜像）；仅地狱难度有效。 */
    function handleFlipSelected(): void {
        const runtime = active
        if (!runtime?.scene || complete.value || difficulty.value !== 'hell' || selectedGroupId.value === null) {
            return
        }
        runtime.scene.flipGroup(selectedGroupId.value)
    }

    function nextTrayId(): string {
        let index = 1
        while (trayIds.value.includes(`tray-${index}`)) {
            index += 1
        }
        return `tray-${index}`
    }

    async function syncTrayLayout(): Promise<void> {
        await nextTick()
        const runtime = active
        if (!runtime?.scene) {
            return
        }
        runtime.scene.refreshPaneLayout()
        persistNow()
    }

    /** 在左下分组区域添加一个独立托盘（最多 3×3=9 个）。 */
    function handleAddGroupTray(): void {
        const runtime = active
        if (!runtime?.scene || trayIds.value.length >= 9) {
            return
        }
        trayIds.value = [...trayIds.value, nextTrayId()]
        void syncTrayLayout()
    }

    /** 删除一个托盘，里面的拼图退回右侧待拼区；最后一个托盘不可删除。 */
    function handleRemoveGroupTray(trayId: string): void {
        const runtime = active
        if (!runtime || trayIds.value.length <= 1 || !trayIds.value.includes(trayId)) {
            return
        }
        for (const group of runtime.engine.groups) {
            if (group.trayId === trayId) {
                group.trayId = undefined
            }
        }
        trayIds.value = trayIds.value.filter((id) => id !== trayId)
        void syncTrayLayout()
    }

    function confirmFrameRename(name: string): void {
        const dialog = frameRenameDialog.value
        const runtime = active
        if (!dialog || !runtime) {
            return
        }
        if (!runtime.engine.renameFrame(dialog.frameId, name)) {
            return
        }
        runtime.scene?.syncFrames()
        minimapGeometry.value = buildMinimapGeometry(runtime.engine.board, runtime.engine.groups, runtime.engine.frames)
        frameRenameDialog.value = null
        persistNow()
    }

    function cancelFrameRename(): void {
        frameRenameDialog.value = null
    }

    function handleFrameDeleteRequest(frameId: number): void {
        const runtime = active
        const frame = runtime?.engine.getFrame(frameId)
        if (!runtime || !frame) {
            return
        }
        const frameName = frame.name
        askConfirm({
            title: '删除这个分组？',
            message: `「${frameName}」的分组框会删除，里面的拼图不受影响。`,
            confirmLabel: '删除分组',
            cancelLabel: '保留',
            onConfirm: async () => {
                if (active !== runtime || !runtime.engine.removeFrame(frameId)) {
                    return
                }
                runtime.scene?.syncFrames()
                minimapGeometry.value = buildMinimapGeometry(
                    runtime.engine.board,
                    runtime.engine.groups,
                    runtime.engine.frames,
                )
                persistNow()
                showToast(`已删除「${frameName}」`)
            },
        })
    }

    function handleMinimapNavigate(point: Point): void {
        const runtime = active
        if (!runtime?.scene || complete.value) {
            return
        }
        runtime.scene.centerOnWorld(point)
    }

    function handleBackToSetup(): void {
        const runtime = active
        if (!runtime || complete.value) {
            return
        }
        stopClock()
        const flushed = persistNow()
        runtime.scene?.destroy()
        active = null
        forgetImage()
        clearPlayingState()
        screen.value = 'home'
        void (async () => {
            await flushed
            await refreshSavedSummaries()
        })().catch((error) => showToast(describeError(error)))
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
                sessionId: newSessionId(),
                difficulty: runtime.difficulty,
                blindMode: runtime.blindMode,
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
        await refreshSavedSummaries()
    }

    function clearPlayingState(): void {
        complete.value = false
        completion.value = null
        gameInfo.value = null
        selectedGroupId.value = null
        minimapGeometry.value = null
        paneViewports.value = null
        frameRenameDialog.value = null
        resetTimer()
        saveState.value = 'idle'
    }

    async function handleContinue(recordId: string): Promise<void> {
        const record = getSavedRecord(recordId)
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
            blindMode.value = record.blindMode === true
            trayIds.value = record.trays?.length ? [...record.trays] : ['tray-1']
            scatterSide.value = record.scatterSide === 'right' ? 'right' : 'bottom'
            await launchRuntime(image, {
                seed: record.seed,
                cols: record.cols,
                rows: record.rows,
                targetCount: record.targetCount,
                sessionId: record.id,
                difficulty: record.difficulty,
                blindMode: record.blindMode === true,
                scatterSide: record.scatterSide === 'right' ? 'right' : 'bottom',
                scatterLayoutVersion: record.scatterLayoutVersion,
                groups: record.groups,
                frames: record.frames,
                moves: record.moves,
                hints: record.hints,
                timer: record.timer,
            })
            persistNow()
        } catch (error) {
            await removeSavedSession(recordId)
            showToast('上次的拼图无法继续，已移除这个暂存')
            console.warn('[拼图] 恢复失败', error)
        } finally {
            loadingImage.value = false
            loadingLabel.value = ''
        }
    }

    function handleRemoveSaved(id: string): void {
        const summary = savedSummaries.value.find((item) => item.id === id)
        if (!summary) {
            return
        }
        askConfirm({
            title: '移除这个暂存？',
            message: `「${summary.title}」的拼图进度、用时和步数都会被移除，无法恢复。`,
            confirmLabel: '移除',
            cancelLabel: '保留',
            onConfirm: async () => {
                await removeSavedSession(id)
            },
        })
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
        void restoreSavedSummaries()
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
        savedSummaries,
        gameInfo,
        elapsedMs,
        saveState,
        toast,
        confirmDialog,
        complete,
        completion,
        chooseFile,
        choosePreset,
        cropImage,
        leaveSetupToHome,
        handleStartFromSetup,
        handleContinue,
        handleRemoveSaved,
        handleBackToSetup,
        handleReplay,
        handleFinishToNewImage,
        handleHint,
        autoResolveOverlaps,
        handleToggleAutoResolve,
        scatterSide,
        handleArrangeScatter,
        handleSwapScatterSide,
        referenceOpacity,
        edgeMarksVisible,
        blindMode,
        handleSetReferenceOpacity,
        handleToggleEdgeMarks,
        viewLocked,
        handleToggleViewLock,
        cornerLock,
        handleToggleCornerLock,
        liveMode,
        handleToggleLiveMode,
        handleFindPieceByNumber,
        trayIds,
        handleAddGroupTray,
        handleRemoveGroupTray,
        handleRotateSelected,
        canRotateSelected,
        handleFlipSelected,
        canFlipSelected,
        frameRenameDialog,
        confirmFrameRename,
        cancelFrameRename,
        minimapGeometry,
        paneViewports,
        handleMinimapNavigate,
        zoomIn,
        zoomOut,
        fitAllPieces,
        confirmCancel,
        confirmAccept,
    }
}
