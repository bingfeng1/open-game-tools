<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ initialName: string }>()
const emit = defineEmits<{
    confirm: [name: string]
    cancel: []
}>()

const name = ref(props.initialName)
const input = ref<HTMLInputElement | null>(null)

function submit(): void {
    const value = name.value.trim().slice(0, 24)
    if (!value) {
        input.value?.focus()
        return
    }
    emit('confirm', value)
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
        emit('cancel')
    }
}

onMounted(() => {
    window.addEventListener('keydown', handleKeydown)
    void nextTick(() => {
        input.value?.focus()
        input.value?.select()
    })
})
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
    <div class="overlay frame-name-overlay" role="presentation" @mousedown.self="emit('cancel')">
        <form
            class="frame-name-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="frame-name-title"
            @submit.prevent="submit"
        >
            <p class="eyebrow"><span></span>GROUP LABEL</p>
            <h2 id="frame-name-title">给分组起个名字</h2>
            <label class="visually-hidden" for="frame-name-input">分组名称</label>
            <input
                id="frame-name-input"
                ref="input"
                v-model="name"
                class="frame-name-input"
                type="text"
                maxlength="24"
                autocomplete="off"
                placeholder="分组名称"
            />
            <div class="confirm-actions">
                <button class="secondary-button" type="button" @click="emit('cancel')">取消</button>
                <button class="primary-button primary-button--compact" type="submit">保存名称</button>
            </div>
        </form>
    </div>
</template>
