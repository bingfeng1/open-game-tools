<script setup lang="ts">
import { computed, ref } from 'vue'
import type { MinimapGeometry, PaneViewports, Point } from '../jigsaw/types'

const props = defineProps<{
    geometry: MinimapGeometry
    viewports: PaneViewports
}>()
const emit = defineEmits<{
    navigate: [point: Point]
}>()

const svgRef = ref<SVGSVGElement | null>(null)
let dragging = false
const viewBox = computed(() => {
    const bounds = props.geometry.bounds
    const padding = Math.max(bounds.width, bounds.height) * 0.035
    return `${bounds.x - padding} ${bounds.y - padding} ${bounds.width + padding * 2} ${bounds.height + padding * 2}`
})

function worldPoint(event: PointerEvent): Point | null {
    const svg = svgRef.value
    const matrix = svg?.getScreenCTM()
    if (!svg || !matrix) {
        return null
    }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return { x: point.x, y: point.y }
}

function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
        return
    }
    const point = worldPoint(event)
    if (!point) {
        return
    }
    event.preventDefault()
    dragging = true
    svgRef.value?.setPointerCapture(event.pointerId)
    emit('navigate', point)
}

function handlePointerMove(event: PointerEvent): void {
    if (!dragging) {
        return
    }
    const point = worldPoint(event)
    if (point) {
        emit('navigate', point)
    }
}

function handlePointerEnd(event: PointerEvent): void {
    if (!dragging) {
        return
    }
    dragging = false
    if (svgRef.value?.hasPointerCapture(event.pointerId)) {
        svgRef.value.releasePointerCapture(event.pointerId)
    }
}
</script>

<template>
    <aside class="minimap" aria-label="拼图导航">
        <div class="minimap-head">
            <span>拼图导航</span>
            <small>点击或拖动定位</small>
        </div>
        <svg
            ref="svgRef"
            class="minimap-map"
            :viewBox="viewBox"
            preserveAspectRatio="xMidYMid meet"
            role="group"
            aria-label="拼图小地图，点击或拖动可移动到对应位置"
            @pointerdown="handlePointerDown"
            @pointermove="handlePointerMove"
            @pointerup="handlePointerEnd"
            @pointercancel="handlePointerEnd"
            @lostpointercapture="handlePointerEnd"
        >
            <rect
                class="minimap-board"
                :x="geometry.board.x"
                :y="geometry.board.y"
                :width="geometry.board.width"
                :height="geometry.board.height"
            />
            <rect
                v-for="frame in geometry.frames"
                :key="'frame-' + frame.id"
                class="minimap-frame"
                :x="frame.x"
                :y="frame.y"
                :width="frame.width"
                :height="frame.height"
            />
            <rect
                v-for="piece in geometry.pieces"
                :key="piece.id"
                class="minimap-piece"
                :x="piece.x"
                :y="piece.y"
                :width="piece.width"
                :height="piece.height"
            />
            <rect
                class="minimap-viewport"
                :class="{ 'minimap-viewport--active': viewports.active === 'left' }"
                :x="viewports.left.viewport.x"
                :y="viewports.left.viewport.y"
                :width="viewports.left.viewport.width"
                :height="viewports.left.viewport.height"
            />
            <rect
                class="minimap-viewport"
                :class="{ 'minimap-viewport--active': viewports.active === 'right' }"
                :x="viewports.right.viewport.x"
                :y="viewports.right.viewport.y"
                :width="viewports.right.viewport.width"
                :height="viewports.right.viewport.height"
            />
        </svg>
    </aside>
</template>
