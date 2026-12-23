<script setup lang="ts">
import { ref } from 'vue'
import { createCompletionCardBlob, saveCompletionCard } from '../jigsaw/completionCard'
import { formatTime } from '../jigsaw/format'
import type { LoadedImage } from '../jigsaw/image'
import type { CompletionResult, Difficulty } from '../jigsaw/types'

const props = defineProps<{
    image: LoadedImage
    result: CompletionResult
    difficulty: Difficulty
    blindMode: boolean
}>()
const emit = defineEmits<{
    replay: []
    'change-image': []
}>()

const savingCard = ref(false)
const cardError = ref('')

async function saveCard(): Promise<void> {
    if (savingCard.value) {
        return
    }
    savingCard.value = true
    cardError.value = ''
    try {
        const blob = await createCompletionCardBlob({
            image: props.image.canvas,
            title: props.image.title,
            elapsedMs: props.result.elapsedMs,
            total: props.result.total,
            moves: props.result.moves,
            hints: props.result.hints,
            difficulty: props.difficulty,
            blindMode: props.blindMode,
        })
        saveCompletionCard(blob, props.image.title)
    } catch (error) {
        cardError.value = error instanceof Error ? error.message : '生成完成卡片失败'
    } finally {
        savingCard.value = false
    }
}
</script>

<template>
    <div class="overlay result-overlay" role="dialog" aria-modal="true" aria-labelledby="complete-title">
        <div class="result-card">
            <div class="result-copy">
                <p class="eyebrow"><span></span>PUZZLE COMPLETE</p>
                <h2 id="complete-title">拼回整幅画面。</h2>
                <p>最后一块已经找到了它的位置。慢慢来，也挺好。</p>
            </div>
            <div class="result-photo">
                <img :src="image.previewUrl" :alt="image.title" draggable="false" />
            </div>
            <div class="result-stats">
                <div><small>用时</small><strong>{{ formatTime(result.elapsedMs) }}</strong></div>
                <div><small>拼块</small><strong>{{ result.total }}<span>片</span></strong></div>
                <div><small>步数</small><strong>{{ result.moves }}</strong></div>
                <div><small>提示</small><strong>{{ result.hints }}<span>次</span></strong></div>
            </div>
            <div class="result-actions">
                <button class="primary-button" type="button" @click="emit('replay')">
                    再拼一次
                    <svg class="icon"><use href="#i-arrow-right" /></svg>
                </button>
                <button class="secondary-button" type="button" :disabled="savingCard" @click="saveCard">
                    {{ savingCard ? '正在生成…' : '保存完成卡片' }}
                </button>
                <button class="secondary-button" type="button" @click="emit('change-image')">换一张图</button>
            </div>
            <p v-if="cardError" class="result-card-error">{{ cardError }}</p>
        </div>
    </div>
</template>
