<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Rect } from '../jigsaw/types'

const props = defineProps<{ viewport: Rect }>()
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
    event.preventDefault()
    root.value?.setPointerCapture(event.pointerId)
    dragging = true
    startX = point.x
    startY = point.y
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
    box.value = {
        left: Math.min(startX, point.x),
        top: Math.min(startY, point.y),
        width: Math.abs(point.x - startX),
        height: Math.abs(point.y - startY),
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
    const scaleX = viewport.width / point.width
    const scaleY = viewport.height / point.height
    emit('create', {
        x: viewport.x + current.left * scaleX,
        y: viewport.y + current.top * scaleY,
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
