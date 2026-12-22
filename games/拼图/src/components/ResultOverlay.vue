<script setup lang="ts">
import { formatTime } from '../jigsaw/format'
import type { LoadedImage } from '../jigsaw/image'
import type { CompletionResult } from '../jigsaw/types'

defineProps<{
    image: LoadedImage
    result: CompletionResult
}>()
const emit = defineEmits<{
    replay: []
    'change-image': []
}>()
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
                <button class="secondary-button" type="button" @click="emit('change-image')">换一张图</button>
            </div>
        </div>
    </div>
</template>
