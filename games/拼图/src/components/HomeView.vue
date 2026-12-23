<script setup lang="ts">
import { computed, ref } from 'vue'
import { difficultyLabel, formatTime, hidesProgress } from '../jigsaw/format'
import { MAX_PIECES } from '../jigsaw/grid'
import { PRESETS, type PresetDefinition } from '../jigsaw/presets'
import SavedSessionsOverlay from './SavedSessionsOverlay.vue'
import type { SavedSummary } from '../jigsaw/session'

const props = defineProps<{
    savedSummaries: SavedSummary[]
    loading: boolean
}>()
const emit = defineEmits<{
    'choose-file': [file: File]
    'choose-preset': [preset: PresetDefinition]
    continue: [id: string]
    remove: [id: string]
}>()
const fileInput = ref<HTMLInputElement | null>(null)
const savedSummary = computed(() => props.savedSummaries[0] ?? null)
const showAllSaved = ref(false)

function openFilePicker(): void {
    if (!props.loading) {
        fileInput.value?.click()
    }
}

function handleFileInput(event: Event): void {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) {
        emit('choose-file', file)
    }
}

function onDrop(event: DragEvent): void {
    if (props.loading) {
        return
    }
    const file = event.dataTransfer?.files?.[0]
    if (file) {
        emit('choose-file', file)
    }
}
</script>

<template>
    <section class="page home-page" aria-labelledby="home-title" @dragover.prevent @drop.prevent="onDrop">
                <header class="site-header">
                    <div class="brand-lockup">
                        <span class="brand-seal" aria-hidden="true">拼</span>
                        <span class="brand-text">
                            <strong>拼图</strong>
                            <small>PUZZLE &amp; SLOW TIME</small>
                        </span>
                    </div>
                    <div class="header-actions">
                        <span class="header-note">一块一块，把画面带回来</span>
                        <button class="history-button" type="button" @click="showAllSaved = true">
                            <svg class="icon"><use href="#i-clock" /></svg>
                            <span>暂存历史</span>
                            <strong>{{ savedSummaries.length }}</strong>
                        </button>
                    </div>
                </header>

                <div class="home-main">
                    <div v-if="savedSummary" class="continue-row">
                        <button
                            class="continue-card"
                            type="button"
                            :disabled="loading"
                            @click="emit('continue', savedSummary.id)"
                        >
                            <span class="continue-thumb">
                                <img :src="savedSummary.thumbnailUrl" alt="" draggable="false" />
                            </span>
                            <span class="continue-copy">
                                <small>上次还没拼完</small>
                                <strong>{{ savedSummary.title }}</strong>
                                <span>
                                    {{ savedSummary.total }} 片 · {{ difficultyLabel(savedSummary.difficulty) }}{{ savedSummary.blindMode ? ' · 盲拼' : '' }} ·
                                    <template v-if="hidesProgress(savedSummary.difficulty)">进度已隐藏</template>
                                    <template v-else>完成 {{ Math.round(savedSummary.progress * 100) }}%</template>
                                    · 用时 {{ formatTime(savedSummary.elapsedMs) }}
                                </span>
                            </span>
                            <span class="continue-action">
                                继续拼图
                                <svg class="icon"><use href="#i-arrow-right" /></svg>
                            </span>
                        </button>
                    </div>

                    <div class="hero-grid">
                        <div class="hero-copy">
                            <p class="eyebrow"><span></span>A QUIET LITTLE PUZZLE</p>
                            <h1 id="home-title">
                                把喜欢的画面，<br />
                                <em>一块一块</em>拼回来。
                            </h1>
                            <p class="hero-lead">
                                上传一张图片，按它的比例裁成拼图。每一块都有真实的凸耳与凹槽，慢慢地，把风景拼完整。
                            </p>

                            <button class="upload-zone" type="button" :disabled="loading" @click="openFilePicker">
                                <span class="upload-icon">
                                    <svg class="icon"><use href="#i-image" /></svg>
                                    <i><svg class="icon"><use href="#i-plus" /></svg></i>
                                </span>
                                <span class="upload-copy">
                                    <strong>选择一张图片</strong>
                                    <small>拖入图片，或按 Ctrl+V 粘贴截图 · JPG / PNG / WebP · 不超过 30 MB</small>
                                </span>
                                <svg class="icon upload-arrow"><use href="#i-arrow-right" /></svg>
                            </button>

                            <div class="feature-row" aria-label="特点">
                                <span><i class="feature-dot"></i>只在本地处理</span>
                                <span :title="`具体可切片数会按图片分辨率自动限制，最高 ${MAX_PIECES} 片`"><i class="feature-dot"></i>6–{{ MAX_PIECES }} 片</span>
                                <span><i class="feature-dot"></i>真实咬合轮廓</span>
                            </div>
                        </div>

                        <aside class="preset-column" aria-label="内置预设">
                            <div class="section-mini">
                                <span>试一试</span>
                                <small>或者，从一张开始</small>
                            </div>
                            <div class="preset-list">
                                <button
                                    v-for="(preset, index) in PRESETS"
                                    :key="preset.id"
                                    class="preset-card"
                                    type="button"
                                    :disabled="loading"
                                    @click="emit('choose-preset', preset)"
                                >
                                    <img :src="preset.url" :alt="preset.title" draggable="false" />
                                    <span class="preset-shade"></span>
                                    <span class="preset-number">0{{ index + 1 }}</span>
                                    <span class="preset-caption">
                                        <small>{{ preset.subtitle }}</small>
                                        <strong>{{ preset.title }}</strong>
                                    </span>
                                    <span class="preset-go"><svg class="icon"><use href="#i-arrow-right" /></svg></span>
                                </button>
                            </div>
                        </aside>
                    </div>
                </div>

                <footer class="home-footer">
                    <span>OPEN GAME TOOLS</span>
                    <span>所有裁切与拼合，都在这台电脑上完成。</span>
                </footer>
                <input
                    ref="fileInput"
                    class="visually-hidden"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    @change="handleFileInput"
                />
            </section>

    <SavedSessionsOverlay
        v-if="showAllSaved"
        :sessions="savedSummaries"
        @close="showAllSaved = false"
        @continue="emit('continue', $event)"
        @remove="emit('remove', $event)"
    />
</template>
