<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import type { ConfirmDialogState } from '../composables/useFeedback'

defineProps<{ dialog: ConfirmDialogState }>()
const emit = defineEmits<{ cancel: []; confirm: [] }>()

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
        emit('cancel')
    }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
    <div class="overlay confirm-overlay" role="presentation" @mousedown.self="emit('cancel')">
        <div class="confirm-card" role="alertdialog" aria-modal="true" :aria-label="dialog.title">
            <span class="confirm-mark"><svg class="icon"><use href="#i-spark" /></svg></span>
            <h2>{{ dialog.title }}</h2>
            <p>{{ dialog.message }}</p>
            <div class="confirm-actions">
                <button class="secondary-button" type="button" @click="emit('cancel')">
                    {{ dialog.cancelLabel }}
                </button>
                <button class="primary-button primary-button--compact" type="button" @click="emit('confirm')">
                    {{ dialog.confirmLabel }}
                    <svg class="icon"><use href="#i-arrow-right" /></svg>
                </button>
            </div>
        </div>
    </div>
</template>
