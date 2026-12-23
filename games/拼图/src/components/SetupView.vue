<script setup lang="ts">
import { computed, ref } from 'vue'
import { chooseGrid, getMaxPieces, MIN_PIECES, recommendTarget } from '../jigsaw/grid'
import type { LoadedImage } from '../jigsaw/image'
import type { Difficulty, Rect } from '../jigsaw/types'
import ImageCropOverlay from './ImageCropOverlay.vue'

const props = defineProps<{
    image: LoadedImage
}>()
const emit = defineEmits<{ back: []; start: []; 'crop-image': [rect: Rect] }>()
const targetCount = defineModel<number>('targetCount', { required: true })
const difficulty = defineModel<Difficulty>('difficulty', { required: true })
const blindMode = defineModel<boolean>('blindMode', { required: true })
const cropOpen = ref(false)

const grid = computed(() => chooseGrid(targetCount.value, props.image.width, props.image.height))
const maxPieces = computed(() => getMaxPieces(props.image.width, props.image.height))
const recommendedCount = computed(() =>
    recommendTarget(props.image.width, props.image.height),
)
const gridExplanation = computed(() => {
    const current = grid.value
    if (current.count === targetCount.value) {
        return `已按画面比例分成 ${current.cols} 列 × ${current.rows} 行，每块接近正方形。`
    }
    return `目标 ${targetCount.value} 片；为了保持比例和匀称的块形，最近的实际网格是 ${current.cols} × ${current.rows}，共 ${current.count} 片。`
})

function clampTarget(value: number): number {
    return Math.min(maxPieces.value, Math.max(MIN_PIECES, Math.round(value)))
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

function applyCrop(rect: Rect): void {
    cropOpen.value = false
    emit('crop-image', rect)
}
</script>

<template>
    <section class="page setup-page">
                <header class="setup-header">
                    <button class="text-back" type="button" @click="emit('back')">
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
                            <span>{{ image.width }} × {{ image.height }}</span>
                            <button class="crop-entry" type="button" @click="cropOpen = true">裁剪画面</button>
                        </div>
                        <div class="preview-matte">
                            <div
                                class="preview-frame"
                                :style="{
                                    '--preview-cols': grid.cols,
                                    '--preview-rows': grid.rows,
                                }"
                            >
                                <img :src="image.previewUrl" :alt="image.title" draggable="false" />
                                <span class="preview-grid" aria-hidden="true"></span>
                            </div>
                        </div>
                        <p class="preview-caption">
                            淡线是分块预览。开始后，每一块的边界会变成真正的凸耳和凹槽。也可以按 Ctrl+V 换成剪贴板里的截图。
                        </p>
                    </div>

                    <div class="setup-panel">
                        <p class="eyebrow"><span></span>MAKE IT YOURS</p>
                        <h1>{{ image.title }}</h1>
                        <p class="panel-lead">决定要拼多少片。片数越多，每一块越小，风景也藏得越深。</p>

                        <div class="difficulty-control">
                            <div class="difficulty-heading">
                                <span>难度</span>
                                <small>{{ difficulty === 'easy' ? '慢慢拼，拼对才会连上' : difficulty === 'normal' ? '拼块带旋转，转对方向才能连上' : difficulty === 'hell' ? '随机翻面，翻回正面才算完成' : '可以错拼，进度藏着不显示' }}</small>
                            </div>
                            <div class="difficulty-options" role="radiogroup" aria-label="难度">
                                <button
                                    class="difficulty-option"
                                    :class="{ 'is-active': difficulty === 'easy' }"
                                    type="button"
                                    role="radio"
                                    :aria-checked="difficulty === 'easy'"
                                    @click="difficulty = 'easy'"
                                >
                                    <strong>简单</strong>
                                    <small>只吸附正确相邻的拼块</small>
                                </button>
                                <button
                                    class="difficulty-option"
                                    :class="{ 'is-active': difficulty === 'normal' }"
                                    type="button"
                                    role="radio"
                                    :aria-checked="difficulty === 'normal'"
                                    @click="difficulty = 'normal'"
                                >
                                    <strong>普通</strong>
                                    <small>带旋转，只吸附正确相邻的拼块</small>
                                </button>
                                <button
                                    class="difficulty-option"
                                    :class="{ 'is-active': difficulty === 'hard' }"
                                    type="button"
                                    role="radio"
                                    :aria-checked="difficulty === 'hard'"
                                    @click="difficulty = 'hard'"
                                >
                                    <strong>困难</strong>
                                    <small>可错误咬合，带旋转，隐藏进度</small>
                                </button>
                                <button
                                    class="difficulty-option"
                                    :class="{ 'is-active': difficulty === 'hell' }"
                                    type="button"
                                    role="radio"
                                    :aria-checked="difficulty === 'hell'"
                                    @click="difficulty = 'hell'"
                                >
                                    <strong>地狱</strong>
                                    <small>困难规则 + 随机翻转，翻回正面才完成</small>
                                </button>
                            </div>
                        </div>

                        <label class="blind-toggle">
                            <input v-model="blindMode" type="checkbox" />
                            <span>
                                <strong>盲拼模式</strong>
                                <small>拼图时不显示参考底图和原图，独立于难度</small>
                            </span>
                        </label>

                        <div class="count-control">
                            <div class="count-heading">
                                <span>目标片数</span>
                                <span class="count-big">{{ targetCount }}<small>片</small></span>
                            </div>
                            <input
                                class="target-range"
                                type="range"
                                :min="MIN_PIECES"
                                :max="maxPieces"
                                step="1"
                                :value="targetCount"
                                aria-label="目标片数"
                                @input="onRangeInput"
                            />
                            <div class="range-ends"><span>轻一点 · 6</span><span>{{ maxPieces }} · 尽兴一点</span></div>
                            <p class="piece-limit-note">按当前图片 {{ image.width }} × {{ image.height }} 的清晰度，本图最多 {{ maxPieces }} 片；全局上限 1000 片。</p>
                            <div class="target-number-row">
                                <label for="target-number">也可以直接输入</label>
                                <span class="number-field">
                                    <input
                                        id="target-number"
                                        type="number"
                                        inputmode="numeric"
                                        :min="MIN_PIECES"
                                        :max="maxPieces"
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
                                <strong>{{ grid.count }}<span>片</span></strong>
                            </div>
                            <div class="actual-dims" aria-label="实际行列">
                                <span>{{ grid.cols }} 列</span>
                                <i>×</i>
                                <span>{{ grid.rows }} 行</span>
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

                        <button class="primary-button" type="button" @click="emit('start')">
                            <span>开始拼图</span>
                            <svg class="icon"><use href="#i-arrow-right" /></svg>
                        </button>
                        <p class="overwrite-note">开始后会自动暂存，可在首页同时保留多局对局。</p>
                    </div>
                </div>
            </section>
    <ImageCropOverlay v-if="cropOpen" :image="image" @apply="applyCrop" @cancel="cropOpen = false" />
</template>
