<script setup lang="ts">
import type { ToastState } from '../composables/useFeedback'

defineProps<{ toast: ToastState | null }>()
</script>

<template>
    <Transition name="toast">
        <div v-if="toast" :key="toast.id" class="toast" role="status">{{ toast.message }}</div>
    </Transition>
</template>
