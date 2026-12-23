<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Rect } from '../jigsaw/types'

const props = defineProps<{ viewport: Rect; screen: Rect }>()
const emit = defineEmits<{
    create: [rect: Rect]
    cancel: []
}>()

const root = ref<HTMLDivElement | null>(null)
const box = ref<{ left: number; top: number; width: number; height: number } | null>(null)
let dragging = false
let startX = 0
let startY = 0

const boxStyle = computed(() => {
    const current = box.value
    if (!current) {
        return undefined
    }
    return {
        left: `${current.left}px`,
        top: `${current.top}px`,
        width: `${current.width}px`,
        height: `${current.height}px`,
    }
})

function localPoint(event: PointerEvent): { x: number; y: number; width: number; height: number } | null {
    const rect = root.value?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) {
        return null
    }
    return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        width: rect.width,
        height: rect.height,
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
    const pane = props.screen
    if (point.x < pane.x || point.x > pane.x + pane.width || point.y < pane.y || point.y > pane.y + pane.height) {
        return
    }
    event.preventDefault()
    root.value?.setPointerCapture(event.pointerId)
    dragging = true
    startX = Math.min(pane.x + pane.width, Math.max(pane.x, point.x))
    startY = Math.min(pane.y + pane.height, Math.max(pane.y, point.y))
    box.value = { left: startX, top: startY, width: 0, height: 0 }
}

function handlePointerMove(event: PointerEvent): void {
    if (!dragging) {
        return
    }
    const point = localPoint(event)
    if (!point) {
        return
    }
    const pane = props.screen
    const x = Math.min(pane.x + pane.width, Math.max(pane.x, point.x))
    const y = Math.min(pane.y + pane.height, Math.max(pane.y, point.y))
    box.value = {
        left: Math.min(startX, x),
        top: Math.min(startY, y),
        width: Math.abs(x - startX),
        height: Math.abs(y - startY),
    }
}

function handlePointerUp(event: PointerEvent): void {
    if (!dragging) {
        return
    }
    dragging = false
    if (root.value?.hasPointerCapture(event.pointerId)) {
        root.value.releasePointerCapture(event.pointerId)
    }
    const point = localPoint(event)
    const current = box.value
    box.value = null
    if (!point || !current || current.width < 8 || current.height < 8) {
        emit('cancel')
        return
    }
    const viewport = props.viewport
    const pane = props.screen
    const scaleX = viewport.width / pane.width
    const scaleY = viewport.height / pane.height
    emit('create', {
        x: viewport.x + (current.left - pane.x) * scaleX,
        y: viewport.y + (current.top - pane.y) * scaleY,
        width: current.width * scaleX,
        height: current.height * scaleY,
    })
}

function cancel(): void {
    dragging = false
    box.value = null
    emit('cancel')
}

function handleLostCapture(): void {
    if (dragging) {
        cancel()
    }
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
        cancel()
    }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
    <div
        ref="root"
        class="frame-draw-layer"
        aria-label="框选拼图创建分组"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="cancel"
        @lostpointercapture="handleLostCapture"
    >
        <div class="frame-draw-tip">按住拖动，框选要放进分组的拼图 <kbd>Esc</kbd> 取消</div>
        <div v-if="box" class="frame-draw-box" :style="boxStyle"></div>
    </div>
</template>
