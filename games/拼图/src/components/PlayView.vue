<script setup lang="ts">
import { computed, ref } from 'vue'
import { difficultyLabel, formatTime, hidesProgress } from '../jigsaw/format'
import type { LoadedImage } from '../jigsaw/image'
import type { Difficulty, EngineSnapshot, MinimapGeometry, PaneId, PaneViewports, Point, Rect, SaveState } from '../jigsaw/types'
import FrameDrawOverlay from './FrameDrawOverlay.vue'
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
}>()
const emit = defineEmits<{
    back: []
    hint: []
    reshuffle: []
    'zoom-in': []
    'zoom-out': []
    'fit-all': []
    'spread-overlaps': []
    'toggle-auto-resolve': []
    'rotate-selected': [direction: 1 | -1]
    'reference-opacity': [value: number]
    'toggle-edge-marks': []
    'minimap-navigate': [point: Point]
    'create-frame': [rect: Rect]
}>()

const canvasHost = ref<HTMLDivElement | null>(null)
const splitRatio = ref(0.5)
const showOriginal = ref(false)
const groupDrawing = ref(false)
const minimapOpen = ref(false)
const activePane = computed<PaneId>(() => props.paneViewports?.active ?? 'left')
const activeView = computed(() => (props.paneViewports ? props.paneViewports[activePane.value] : null))
const workspaceColumns = computed(() => `${splitRatio.value}fr 12px ${1 - splitRatio.value}fr`)
const progressPercent = computed(() => Math.round((props.info?.progress ?? 0) * 100))

function handleReferenceOpacity(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(value)) {
        emit('reference-opacity', Math.min(100, Math.max(0, Math.round(value))))
    }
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

function toggleGroupDrawing(): void {
    groupDrawing.value = !groupDrawing.value
}

function handleFrameDrawCreate(rect: Rect): void {
    groupDrawing.value = false
    emit('create-frame', rect)
}

function handleFrameDrawCancel(): void {
    groupDrawing.value = false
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
                            class="tool-button tool-button--spread"
                            type="button"
                            title="把重叠压住的拼图移到空位"
                            aria-label="移出重叠"
                            @click="emit('spread-overlaps')"
                        >
                            <svg class="icon"><use href="#i-unstack" /></svg>
                            <span>移出重叠</span>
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
                        <button
                            class="tool-button tool-button--frame"
                            :class="{ 'is-active': groupDrawing }"
                            type="button"
                            :title="groupDrawing ? '取消框选分组（Esc）' : '框选拼图创建命名分组；拖动分组标题栏可整组移动'"
                            :aria-label="groupDrawing ? '取消新建分组' : '新建分组'"
                            :aria-pressed="groupDrawing"
                            :disabled="!paneViewports"
                            @click="toggleGroupDrawing"
                        >
                            <svg class="icon"><use href="#i-group" /></svg>
                            <span>{{ groupDrawing ? '取消分组' : '新建分组' }}</span>
                        </button>
                        <button class="tool-button" type="button" :title="blindMode ? '盲拼模式下不能查看原图' : '查看完整原图'" :aria-label="blindMode ? '盲拼模式下不能查看原图' : '查看完整原图'" :disabled="blindMode" @click="showOriginal = true">
                            <svg class="icon"><use href="#i-eye" /></svg>
                            <span>原图</span>
                        </button>
                        <button class="tool-button" type="button" title="重新打散这一局" aria-label="重新打散这一局" @click="emit('reshuffle')">
                            <svg class="icon"><use href="#i-shuffle" /></svg>
                            <span>重新打散</span>
                        </button>
                    </div>
                </header>

                <div class="play-main">
                    <div class="play-stage">
                        <div class="workspace-split" :style="{ gridTemplateColumns: workspaceColumns }">
                            <div
                                class="workspace-pane workspace-pane--left"
                                :class="{ 'is-active': activePane === 'left' }"
                                data-puzzle-pane="left"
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
                            <div
                                class="workspace-pane workspace-pane--right"
                                :class="{ 'is-active': activePane === 'right' }"
                                data-puzzle-pane="right"
                                aria-hidden="true"
                            ></div>
                        </div>
                        <div ref="canvasHost" class="puzzle-canvas-host"></div>
                        <FrameDrawOverlay
                            v-if="groupDrawing && activeView"
                            :viewport="activeView.viewport"
                            :screen="activeView.screen"
                            @create="handleFrameDrawCreate"
                            @cancel="handleFrameDrawCancel"
                        />
                    </div>
                    <footer class="play-dock">
                        <div class="play-dock-main">
                            <div class="play-dock-controls">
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
                                <button
                                    class="dock-minimap-toggle"
                                    :class="{ 'is-active': minimapOpen }"
                                    type="button"
                                    :title="minimapOpen ? '收起小地图，释放拼图区域' : '在底部展开小地图，不遮挡拼图'"
                                    :aria-label="minimapOpen ? '收起小地图' : '展开小地图'"
                                    :aria-expanded="minimapOpen"
                                    aria-controls="puzzle-minimap"
                                    :disabled="!minimapGeometry || !paneViewports"
                                    @click="minimapOpen = !minimapOpen"
                                >
                                    <svg class="icon" aria-hidden="true"><use href="#i-map" /></svg>
                                    <span>{{ minimapOpen ? '收起地图' : '小地图' }}</span>
                                </button>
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
                        <PuzzleMinimap
                            v-if="minimapOpen && minimapGeometry && paneViewports"
                            id="puzzle-minimap"
                            :geometry="minimapGeometry"
                            :viewports="paneViewports"
                            @navigate="emit('minimap-navigate', $event)"
                        />
                    </footer>
                </div>
            </section>

    <Transition name="fade">
        <OriginalOverlay v-if="showOriginal" :image="image" @close="showOriginal = false" />
    </Transition>
</template>
