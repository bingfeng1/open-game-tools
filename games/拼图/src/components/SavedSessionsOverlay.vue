<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { difficultyLabel, formatSavedAt, formatTime, hidesProgress } from '../jigsaw/format'
import type { SavedSummary } from '../jigsaw/session'

defineProps<{ sessions: SavedSummary[] }>()
const emit = defineEmits<{
    close: []
    continue: [id: string]
    remove: [id: string]
}>()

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
        class="overlay saved-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-title"
        @mousedown.self="emit('close')"
    >
        <div class="saved-modal">
            <button class="modal-close" type="button" aria-label="关闭暂存列表" @click="emit('close')">
                <svg class="icon"><use href="#i-close" /></svg>
            </button>
            <div class="saved-modal-head">
                <p class="eyebrow"><span></span>PAUSED GAMES</p>
                <h2 id="saved-title">暂存的对局</h2>
                <p>离开的对局都会自动留在这里。它们只保存在当前浏览器中，点一局就可以接着拼。</p>
            </div>
            <div v-if="sessions.length" class="saved-modal-list">
                <article v-for="session in sessions" :key="session.id" class="saved-row">
                    <button class="saved-row-open" type="button" @click="emit('continue', session.id)">
                        <span class="saved-row-thumb">
                            <img :src="session.thumbnailUrl" alt="" draggable="false" />
                        </span>
                        <span class="saved-row-info">
                            <strong>{{ session.title }}</strong>
                            <span>{{ session.total }} 片 · {{ difficultyLabel(session.difficulty) }}{{ session.blindMode ? ' · 盲拼' : '' }}</span>
                            <small>
                                <template v-if="!hidesProgress(session.difficulty)">
                                    完成 {{ Math.round(session.progress * 100) }}% ·
                                </template>
                                <template v-else>进度已隐藏 ·</template>
                                用时 {{ formatTime(session.elapsedMs) }} ·
                                {{ formatSavedAt(session.updatedAt) }} 暂存
                            </small>
                        </span>
                        <svg class="icon saved-row-go"><use href="#i-arrow-right" /></svg>
                    </button>
                    <button class="saved-row-remove" type="button" @click="emit('remove', session.id)">移除</button>
                </article>
            </div>
            <div v-else class="saved-empty">
                <svg class="icon"><use href="#i-clock" /></svg>
                <strong>还没有暂存的对局</strong>
                <p>拼图时点左上角的“暂存并返回首页”，这一局就会出现在这里。</p>
            </div>
        </div>
    </div>
</template>
