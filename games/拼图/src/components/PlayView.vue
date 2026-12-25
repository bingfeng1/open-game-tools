<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { difficultyLabel, formatTime, hidesProgress } from '../jigsaw/format'
import type { LoadedImage } from '../jigsaw/image'
import type { Difficulty, EngineSnapshot, MinimapGeometry, PaneId, PaneViewports, Point, SaveState, ScatterSide } from '../jigsaw/types'
import OriginalOverlay from './OriginalOverlay.vue'
import PuzzleMinimap from './PuzzleMinimap.vue'

const props = defineProps<{
    image: LoadedImage
    difficulty: Difficulty
    info: EngineSnapshot | null
    elapsedMs: number
    saveState: SaveState
    minimapGeometry: MinimapGeometry | null
    paneViewports: PaneViewports | null
    autoResolveOverlaps: boolean
    canRotate: boolean
    referenceOpacity: number
    edgeMarksVisible: boolean
    blindMode: boolean
    trayIds: string[]
    scatterSide: ScatterSide
    viewLocked: boolean
    cornerLock: boolean
    liveMode: boolean
}>()
const emit = defineEmits<{
    back: []
    hint: []
    'zoom-in': []
    'zoom-out': []
    'fit-all': []
    'toggle-auto-resolve': []
    'arrange-scatter': []
    'swap-scatter-side': []
    'rotate-selected': [direction: 1 | -1]
    'reference-opacity': [value: number]
    'toggle-edge-marks': []
    'toggle-view-lock': []
    'toggle-corner-lock': []
    'toggle-live-mode': []
    'find-piece-by-number': [number: number]
    'add-group-tray': []
    'remove-group-tray': [trayId: string]
    'minimap-navigate': [point: Point]
}>()

const canvasHost = ref<HTMLDivElement | null>(null)
const splitRatio = ref(0.5)
const showOriginal = ref(false)
const leftBoardWeight = ref(1.6)
const leftGroupWeight = ref(1)
const trayRowWeights = ref<number[]>([])
const trayColWeights = ref<number[][]>([])
const findNumber = ref('')
const activePane = computed<PaneId>(() => props.paneViewports?.active ?? 'left')
const workspaceColumns = computed(() => `${splitRatio.value}fr 12px ${1 - splitRatio.value}fr`)
const workspaceRows = computed(
    () => `minmax(0, ${leftBoardWeight.value}fr) 10px minmax(0, ${leftGroupWeight.value}fr)`,
)
const progressPercent = computed(() => Math.round((props.info?.progress ?? 0) * 100))

function handleReferenceOpacity(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(value)) {
        emit('reference-opacity', Math.min(100, Math.max(0, Math.round(value))))
    }
}

function submitFindNumber(): void {
    const raw = findNumber.value.trim()
    if (!raw) {
        return
    }
    emit('find-piece-by-number', Number(raw))
}
const trayRows = computed<string[][]>(() => {
    const count = props.trayIds.length
    const columns = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(count))))
    const rows: string[][] = []
    for (let index = 0; index < count; index += columns) {
        rows.push(props.trayIds.slice(index, index + columns))
    }
    return rows
})

function resetTrayWeights(): void {
    trayRowWeights.value = trayRows.value.map(() => 1)
    trayColWeights.value = trayRows.value.map((row) => row.map(() => 1))
}

watch(
    () => props.trayIds.join('|'),
    () => resetTrayWeights(),
    { immediate: true },
)

function clampWeight(value: number, total: number): number {
    return Math.min(total - 0.15, Math.max(0.15, value))
}

function dragOnWindow(event: PointerEvent, onMove: (moveEvent: PointerEvent) => void): void {
    event.preventDefault()
    const move = (moveEvent: PointerEvent): void => onMove(moveEvent)
    const up = (): void => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
}

function beginLeftSplitDrag(event: PointerEvent): void {
    if (event.button !== 0) {
        return
    }
    const host = (event.currentTarget as HTMLElement).parentElement
    if (!host) {
        return
    }
    const rect = host.getBoundingClientRect()
    const startY = event.clientY
    const total = leftBoardWeight.value + leftGroupWeight.value
    const startBoard = leftBoardWeight.value
    dragOnWindow(event, (moveEvent) => {
        const delta = ((moveEvent.clientY - startY) / Math.max(1, rect.height)) * total
        const nextBoard = Math.min(total * 0.8, Math.max(total * 0.25, startBoard + delta))
        leftBoardWeight.value = nextBoard
        leftGroupWeight.value = total - nextBoard
    })
}

function beginTrayRowResize(event: PointerEvent, rowIndex: number): void {
    if (event.button !== 0) {
        return
    }
    const grid = (event.currentTarget as HTMLElement).parentElement
    if (!grid || !trayRowWeights.value[rowIndex + 1]) {
        return
    }
    const rect = grid.getBoundingClientRect()
    const startY = event.clientY
    const total = trayRowWeights.value.reduce((sum, value) => sum + value, 0)
    const startA = trayRowWeights.value[rowIndex] ?? 1
    const startB = trayRowWeights.value[rowIndex + 1] ?? 1
    dragOnWindow(event, (moveEvent) => {
        const delta = ((moveEvent.clientY - startY) / Math.max(1, rect.height)) * total
        const nextA = clampWeight(startA + delta, startA + startB)
        const nextB = startA + startB - nextA
        const next = [...trayRowWeights.value]
        next[rowIndex] = nextA
        next[rowIndex + 1] = nextB
        trayRowWeights.value = next
    })
}

function beginTrayColumnResize(event: PointerEvent, rowIndex: number, columnIndex: number): void {
    if (event.button !== 0) {
        return
    }
    const row = (event.currentTarget as HTMLElement).parentElement
    const weights = trayColWeights.value[rowIndex]
    if (!row || !weights || weights[columnIndex + 1] === undefined) {
        return
    }
    const rect = row.getBoundingClientRect()
    const startX = event.clientX
    const total = weights.reduce((sum, value) => sum + value, 0)
    const startA = weights[columnIndex] ?? 1
    const startB = weights[columnIndex + 1] ?? 1
    dragOnWindow(event, (moveEvent) => {
        const delta = ((moveEvent.clientX - startX) / Math.max(1, rect.width)) * total
        const nextA = clampWeight(startA + delta, startA + startB)
        const nextB = startA + startB - nextA
        const next = trayColWeights.value.map((rowWeights) => [...rowWeights])
        const target = next[rowIndex]
        if (!target) {
            return
        }
        target[columnIndex] = nextA
        target[columnIndex + 1] = nextB
        trayColWeights.value = next
    })
}

const timerText = computed(() => formatTime(props.elapsedMs))
const saveLabel = computed(() => {
    if (props.saveState === 'saving') {
        return '正在保存…'
    }
    if (props.saveState === 'saved') {
        return '已在本地保存'
    }
    if (props.saveState === 'unavailable') {
        return '自动保存不可用'
    }
    return ''
})

function getCanvasHost(): HTMLDivElement | null {
    return canvasHost.value
}

function beginDividerDrag(event: PointerEvent): void {
    if (event.button !== 0) {
        return
    }
    const root = canvasHost.value
    if (!root) {
        return
    }
    event.preventDefault()
    const rect = root.getBoundingClientRect()
    const dividerWidth = 12
    const available = rect.width - dividerWidth
    if (available <= 0) {
        return
    }
    const setFromClientX = (clientX: number): void => {
        const raw = (clientX - rect.left) / available
        const minRatio = Math.min(0.45, Math.max(0.28, 360 / available))
        splitRatio.value = Math.min(1 - minRatio, Math.max(minRatio, raw))
    }
    const onMove = (moveEvent: PointerEvent): void => setFromClientX(moveEvent.clientX)
    const onUp = (): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
}

function resetDivider(): void {
    splitRatio.value = 0.5
}

defineExpose({ getCanvasHost })
</script>

<template>
    <section class="play-page" aria-label="拼图桌">
                <header class="play-bar">
                    <div class="play-bar-main">
                    <div class="play-identity">
                        <button class="icon-button" type="button" title="暂存并返回首页" aria-label="暂存并返回首页" @click="emit('back')">
                            <svg class="icon"><use href="#i-arrow-left" /></svg>
                        </button>
                        <div class="play-title">
                            <strong>{{ image.title }}</strong>
                            <span>{{ info?.total ?? 0 }} 片拼图 · {{ difficultyLabel(difficulty) }}{{ blindMode ? ' · 盲拼' : '' }}</span>
                        </div>
                        <span class="save-chip" :class="{ 'save-chip--warning': saveState === 'unavailable' }">
                            <i></i>{{ saveLabel }}
                        </span>
                    </div>

                    <div v-if="!hidesProgress(difficulty)" class="progress-block">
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
                            <strong>{{ info?.moves ?? 0 }}</strong>
                        </div>
                        <span class="tool-divider"></span>
                        <button class="tool-button" type="button" title="提示一对相邻拼块" aria-label="提示一对相邻拼块" @click="emit('hint')">
                            <svg class="icon"><use href="#i-bulb" /></svg>
                            <span>提示</span>
                        </button>
                        <button
                            class="tool-button tool-button--marks"
                            :class="{ 'is-active': edgeMarksVisible }"
                            type="button"
                            :title="edgeMarksVisible ? '隐藏边块/角块标记（金色=边块，橙色=角块）' : '标记边块（金色）与角块（橙色）'"
                            aria-label="边角块标记开关"
                            :aria-pressed="edgeMarksVisible"
                            @click="emit('toggle-edge-marks')"
                        >
                            <svg class="icon"><use href="#i-edge" /></svg>
                            <span>边角标记</span>
                        </button>
                        <button
                            class="tool-button tool-button--auto"
                            :class="{ 'is-active': autoResolveOverlaps }"
                            type="button"
                            :title="autoResolveOverlaps ? '关闭自动整理' : '开启后先整理已有重叠；之后每次移动会自动把新重叠的拼图移到最近空位'"
                            :aria-label="autoResolveOverlaps ? '关闭自动整理' : '自动整理'"
                            :aria-pressed="autoResolveOverlaps"
                            @click="emit('toggle-auto-resolve')"
                        >
                            <svg class="icon"><use href="#i-spark" /></svg>
                            <span>自动整理</span>
                        </button>
                        <button
                            class="tool-button tool-button--corner-lock"
                            :class="{ 'is-active': cornerLock }"
                            type="button"
                            :title="cornerLock ? '关闭锁定角块：正确就位的角块恢复可拖动' : '开启锁定角块：正确放到画框的角块自动锁定，连上的整组不会被误拖；其他拼块仍可双击拆下修正'"
                            aria-label="锁定角块"
                            :aria-pressed="cornerLock"
                            @click="emit('toggle-corner-lock')"
                        >
                            <svg class="icon"><use href="#i-lock" /></svg>
                            <span>锁定角块</span>
                        </button>
                        <button
                            class="tool-button tool-button--live"
                            :class="{ 'is-active': liveMode }"
                            type="button"
                            :title="liveMode ? '关闭直播模式：隐藏随机编号和查找框' : '开启直播模式：散落拼图显示随机编号，可查找编号并居中高亮'"
                            aria-label="直播模式"
                            :aria-pressed="liveMode"
                            @click="emit('toggle-live-mode')"
                        >
                            <svg class="icon"><use href="#i-live" /></svg>
                            <span>直播模式</span>
                        </button>
                        <button
                            class="tool-button tool-button--rotate"
                            type="button"
                            title="旋转选中的拼图组（右键单击/→/D 顺时针，中键单击/←/A 逆时针；双击右键/中键或 ↑↓/W/S 翻转，仅地狱）"
                            aria-label="旋转选中的拼图组"
                            :disabled="!canRotate"
                            @click="emit('rotate-selected', $event.shiftKey ? -1 : 1)"
                        >
                            <svg class="icon"><use href="#i-rotate" /></svg>
                            <span>旋转</span>
                        </button>
                        <button class="tool-button" type="button" :title="blindMode ? '盲拼模式下不能查看原图' : '查看完整原图'" :aria-label="blindMode ? '盲拼模式下不能查看原图' : '查看完整原图'" :disabled="blindMode" @click="showOriginal = true">
                            <svg class="icon"><use href="#i-eye" /></svg>
                            <span>原图</span>
                        </button>
                    </div>
                    </div>
                    <div class="play-hud">
                        <div class="play-hud-main">
                            <div class="play-hud-controls">
                                <div
                                    class="reference-control"
                                    :class="{ 'is-disabled': blindMode, 'is-off': referenceOpacity === 0 && !blindMode }"
                                    :title="blindMode ? '盲拼模式下不显示参考底图' : '调整画框内参考底图的透明度'"
                                >
                                    <svg class="icon" aria-hidden="true"><use href="#i-image" /></svg>
                                    <label for="reference-opacity">参考图</label>
                                    <input
                                        id="reference-opacity"
                                        type="range"
                                        min="0"
                                        max="100"
                                        step="1"
                                        :value="referenceOpacity"
                                        :disabled="blindMode"
                                        aria-label="参考底图透明度"
                                        :aria-valuetext="blindMode ? '盲拼模式下不可用' : `${referenceOpacity}%`"
                                        @input="handleReferenceOpacity"
                                    />
                                    <output for="reference-opacity">{{ blindMode ? '盲拼' : referenceOpacity === 0 ? '关闭' : `${referenceOpacity}%` }}</output>
                                </div>
                                <div class="pane-legend" aria-hidden="true">
                                    <span :class="{ 'is-active': activePane === 'left' }">拼图板</span>
                                    <span :class="{ 'is-active': activePane === 'right' }">待拼区</span>
                                </div>
                                <div class="layout-tools" role="group" aria-label="待拼区布局">
                                    <button
                                        class="layout-tool"
                                        type="button"
                                        title="把散落在待拼区里的拼图重新排整齐（不影响已拼合的组和分组区域）"
                                        aria-label="整理散落的拼图"
                                        @click="emit('arrange-scatter')"
                                    >
                                        <svg class="icon" aria-hidden="true"><use href="#i-arrange" /></svg>
                                        <span>整理</span>
                                    </button>
                                    <button
                                        class="layout-tool"
                                        :class="{ 'is-active': scatterSide === 'right' }"
                                        type="button"
                                        :title="scatterSide === 'right' ? '把待拼区与分组区域互换：待拼区回到左下角（横排）' : '把待拼区与分组区域互换：待拼区移到右侧（竖排）'"
                                        :aria-label="scatterSide === 'right' ? '把待拼区换回左下角（横排）' : '把待拼区换到右侧（竖排）'"
                                        :aria-pressed="scatterSide === 'right'"
                                        @click="emit('swap-scatter-side')"
                                    >
                                        <svg class="icon" aria-hidden="true"><use href="#i-swap" /></svg>
                                        <span>互换位置</span>
                                    </button>
                                    <button
                                        class="layout-tool"
                                        :class="{ 'is-active': viewLocked }"
                                        type="button"
                                        :title="viewLocked ? '左上拼图区域已锁定：只能缩放，不能拖动画面；点击解锁' : '锁定左上拼图区域的画面：锁定后只能缩放，不能拖动平移'"
                                        :aria-label="viewLocked ? '解锁左上拼图区域的画面' : '锁定左上拼图区域的画面'"
                                        :aria-pressed="viewLocked"
                                        @click="emit('toggle-view-lock')"
                                    >
                                        <svg class="icon" aria-hidden="true"><use href="#i-lock" /></svg>
                                        <span>{{ viewLocked ? '已锁定' : '锁定画面' }}</span>
                                    </button>
                                </div>
                                <div v-if="liveMode" class="live-find">
                                    <label for="live-piece-number">编号</label>
                                    <input
                                        id="live-piece-number"
                                        v-model="findNumber"
                                        type="number"
                                        min="1"
                                        :max="info?.total ?? undefined"
                                        inputmode="numeric"
                                        placeholder="输入"
                                        aria-label="要查找的拼图编号"
                                        @keydown.enter.prevent="submitFindNumber"
                                    />
                                    <button type="button" title="高亮并居中显示这个编号" @click="submitFindNumber">查找</button>
                                </div>
                                <div class="zoom-tools" aria-label="视图控制">
                                    <button type="button" title="缩小" aria-label="缩小" @click="emit('zoom-out')">
                                        <svg class="icon"><use href="#i-minus" /></svg>
                                    </button>
                                    <button type="button" title="放大" aria-label="放大" @click="emit('zoom-in')">
                                        <svg class="icon"><use href="#i-plus" /></svg>
                                    </button>
                                    <span></span>
                                    <button type="button" title="适应当前栏" aria-label="适应当前栏" @click="emit('fit-all')">
                                        <svg class="icon"><use href="#i-fit" /></svg>
                                    </button>
                                </div>
                            </div>
                            <div class="play-tip">
                                <svg class="icon"><use href="#i-spark" /></svg>
                                <span v-if="difficulty === 'hell'">拖动拼块 · 凸凹相合就能连上 · ←/A 逆转，→/D 顺转，↑↓/W/S 翻转 · 右键/中键双击也可翻转 · 翻回正面才完成</span>
                                <span v-else-if="difficulty === 'hard'">拖动拼块 · 凸凹相合就能连上 · ←/A 逆转，→/D 顺转 · 右键单击顺转/中键单击逆转 · 左键双击拆片</span>
                                <span v-else-if="difficulty === 'normal'">拖动拼块 · 相邻且朝向一致才会吸合 · ←/A 逆转，→/D 顺转 · 右键单击顺转/中键单击逆转 · 左键双击拆片</span>
                                <span v-else>拖动拼块 · 正确相邻会自动吸合 · 双击拆下一块 · 在任一栏拖空白处平移 · 滚轮缩放</span>
                            </div>
                        </div>
                    </div>
                    <PuzzleMinimap
                        v-if="minimapGeometry && paneViewports"
                        id="puzzle-minimap"
                        :geometry="minimapGeometry"
                        :viewports="paneViewports"
                        @navigate="emit('minimap-navigate', $event)"
                    />
                </header>

                <div class="play-main">
                    <div class="play-stage">
                        <div
                            class="workspace-split"
                            :class="{ 'is-scatter-right': scatterSide === 'right' }"
                            :style="{ gridTemplateColumns: workspaceColumns, gridTemplateRows: workspaceRows }"
                        >
                            <div
                                class="workspace-pane workspace-pane--left"
                                :class="{ 'is-active': activePane === 'left' }"
                                data-puzzle-pane="left"
                            ></div>
                            <div
                                class="workspace-left-divider"
                                title="拖动调整拼图完成区与下方区域的高度"
                                @pointerdown="beginLeftSplitDrag"
                            ><i></i></div>
                            <div
                                class="workspace-pane workspace-pane--right"
                                :class="{ 'is-active': activePane === 'right' }"
                                data-puzzle-pane="right"
                                aria-hidden="true"
                            ></div>
                            <div
                                class="workspace-divider"
                                role="separator"
                                aria-label="左右栏分隔条，拖动调整宽度"
                                aria-orientation="vertical"
                                title="拖动调整左右栏宽度，双击恢复对半"
                                @pointerdown="beginDividerDrag"
                                @dblclick="resetDivider"
                            >
                                <i></i>
                            </div>
                            <section class="group-area">
                                <div class="group-area-head">
                                    <span>分组区域</span>
                                    <button
                                        class="group-area-add"
                                        type="button"
                                        :disabled="trayIds.length >= 9"
                                        title="添加一个独立分组托盘，最多 3×3 个"
                                        aria-label="添加分组区域"
                                        @click="emit('add-group-tray')"
                                    >
                                        <svg class="icon" aria-hidden="true"><use href="#i-plus" /></svg>
                                        <span>添加区域</span>
                                    </button>
                                </div>
                                <div class="group-tray-grid">
                                    <template v-for="(row, rowIndex) in trayRows" :key="rowIndex">
                                        <div class="group-tray-row" :style="{ flexGrow: trayRowWeights[rowIndex] ?? 1 }">
                                            <template v-for="(trayId, columnIndex) in row" :key="trayId">
                                                <section class="group-tray" :style="{ flexGrow: trayColWeights[rowIndex]?.[columnIndex] ?? 1 }">
                                                    <header class="group-tray-head">
                                                        <span>分组 {{ trayIds.indexOf(trayId) + 1 }}</span>
                                                        <button
                                                            type="button"
                                                            class="group-tray-remove"
                                                            :disabled="trayIds.length <= 1"
                                                            :title="trayIds.length <= 1 ? '至少保留一个分组区域' : '删除这个分组区域（拼图退回待拼区）'"
                                                            :aria-label="`删除分组区域 ${trayIds.indexOf(trayId) + 1}`"
                                                            @click="emit('remove-group-tray', trayId)"
                                                        >×</button>
                                                    </header>
                                                    <div
                                                        class="workspace-pane group-tray-view"
                                                        :class="{ 'is-active': activePane === trayId }"
                                                        :data-puzzle-pane="trayId"
                                                    ></div>
                                                </section>
                                                <div
                                                    v-if="columnIndex < row.length - 1"
                                                    class="group-tray-splitter group-tray-splitter--vertical"
                                                    title="拖动调整左右大小"
                                                    @pointerdown="beginTrayColumnResize($event, rowIndex, columnIndex)"
                                                ><i></i></div>
                                            </template>
                                        </div>
                                        <div
                                            v-if="rowIndex < trayRows.length - 1"
                                            class="group-tray-splitter group-tray-splitter--horizontal"
                                            title="拖动调整上下大小"
                                            @pointerdown="beginTrayRowResize($event, rowIndex)"
                                        ><i></i></div>
                                    </template>
                                </div>
                            </section>
                        </div>
                        <div ref="canvasHost" class="puzzle-canvas-host"></div>
                    </div>
                </div>
            </section>

    <Transition name="fade">
        <OriginalOverlay v-if="showOriginal" :image="image" @close="showOriginal = false" />
    </Transition>
</template>
