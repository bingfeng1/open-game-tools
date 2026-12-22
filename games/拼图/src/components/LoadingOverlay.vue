<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<template>
    <div class="loading-overlay" role="status" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <p>{{ label }}</p>
    </div>
</template>
