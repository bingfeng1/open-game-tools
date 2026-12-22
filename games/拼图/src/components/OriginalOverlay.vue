<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import type { LoadedImage } from '../jigsaw/image'

defineProps<{ image: LoadedImage }>()
const emit = defineEmits<{ close: [] }>()

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
        emit('close')
    }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
    <div
        class="overlay original-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="完整原图"
        @mousedown.self="emit('close')"
    >
        <div class="original-modal">
            <button class="modal-close" type="button" aria-label="关闭原图" @click="emit('close')">
                <svg class="icon"><use href="#i-close" /></svg>
            </button>
            <div class="original-heading">
                <span>原图</span>
                <strong>{{ image.title }}</strong>
            </div>
            <img :src="image.previewUrl" :alt="image.title" draggable="false" />
            <p>Esc 或点击空白处关闭</p>
        </div>
    </div>
</template>
