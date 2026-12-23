<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { LoadedImage } from '../jigsaw/image'
import type { Rect } from '../jigsaw/types'

const props = defineProps<{
    image: LoadedImage
}>()
const emit = defineEmits<{
    apply: [rect: Rect]
    cancel: []
}>()

const stage = ref<HTMLDivElement | null>(null)
const selection = ref({ x: 0, y: 0, width: 1, height: 1 })
let dragging = false
let startX = 0
let startY = 0
let previous = { x: 0, y: 0, width: 1, height: 1 }

const selectionStyle = computed(() => ({
    left: `${selection.value.x * 100}%`,
    top: `${selection.value.y * 100}%`,
    width: `${selection.value.width * 100}%`,
    height: `${selection.value.height * 100}%`,
}))

function localPoint(event: PointerEvent): { x: number; y: number } | null {
    const rect = stage.value?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) {
        return null
    }
    return {
        x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    }
}

function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
        return
    }
    const point = localPoint(event)
    if (!point) {
        return
    }
    event.preventDefault()
    stage.value?.setPointerCapture(event.pointerId)
    dragging = true
    previous = { ...selection.value }
    startX = point.x
    startY = point.y
}

function handlePointerMove(event: PointerEvent): void {
    if (!dragging) {
        return
    }
    const point = localPoint(event)
    if (!point) {
        return
    }
    selection.value = {
        x: Math.min(startX, point.x),
        y: Math.min(startY, point.y),
        width: Math.abs(point.x - startX),
        height: Math.abs(point.y - startY),
    }
}

function handlePointerUp(event: PointerEvent): void {
    if (!dragging) {
        return
    }
    dragging = false
    if (stage.value?.hasPointerCapture(event.pointerId)) {
        stage.value.releasePointerCapture(event.pointerId)
    }
    if (selection.value.width < 0.02 || selection.value.height < 0.02) {
        selection.value = previous
    }
}

function applyCrop(): void {
    const current = selection.value
    if (current.width < 0.02 || current.height < 0.02) {
        return
    }
    const width = props.image.canvas.width
    const height = props.image.canvas.height
    const x = Math.round(current.x * width)
    const y = Math.round(current.y * height)
    emit('apply', {
        x,
        y,
        width: Math.max(1, Math.min(width - x, Math.round(current.width * width))),
        height: Math.max(1, Math.min(height - y, Math.round(current.height * height))),
    })
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
        emit('cancel')
    }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
    <div class="overlay crop-overlay" role="dialog" aria-modal="true" aria-labelledby="crop-title" @mousedown.self="emit('cancel')">
        <div class="crop-card">
            <div class="crop-head">
                <p class="eyebrow"><span></span>CROP THE SCENE</p>
                <h2 id="crop-title">裁剪要拼的画面</h2>
                <p>在图上按住拖动，框选要保留的区域；不拖就保留整张图。应用后会按新的长宽比推荐片数。</p>
            </div>
            <div
                ref="stage"
                class="crop-stage"
                @pointerdown="handlePointerDown"
                @pointermove="handlePointerMove"
                @pointerup="handlePointerUp"
                @pointercancel="handlePointerUp"
            >
                <img :src="image.previewUrl" :alt="image.title" draggable="false" />
                <div class="crop-selection" :style="selectionStyle"></div>
            </div>
            <div class="crop-actions">
                <span class="crop-tip">拖动重新框选 · Esc 取消</span>
                <button class="secondary-button" type="button" @click="emit('cancel')">取消</button>
                <button class="primary-button" type="button" @click="applyCrop">应用裁剪</button>
            </div>
        </div>
    </div>
</template>
