<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppToast from './components/AppToast.vue'
import ConfirmOverlay from './components/ConfirmOverlay.vue'
import FrameNameOverlay from './components/FrameNameOverlay.vue'
import HomeView from './components/HomeView.vue'
import IconSprite from './components/IconSprite.vue'
import LoadingOverlay from './components/LoadingOverlay.vue'
import PlayView from './components/PlayView.vue'
import ResultOverlay from './components/ResultOverlay.vue'
import SetupView from './components/SetupView.vue'
import { clipboardImageFile } from './jigsaw/clipboard'
import { useJigsawGame } from './composables/useJigsawGame'

const playViewRef = ref<{ getCanvasHost: () => HTMLDivElement | null } | null>(null)

const {
    screen,
    setupImage,
    targetCount,
    difficulty,
    savedSummaries,
    loadingImage,
    loadingLabel,
    gameInfo,
    elapsedMs,
    saveState,
    toast,
    confirmDialog,
    complete,
    completion,
    chooseFile,
    choosePreset,
    leaveSetupToHome,
    handleStartFromSetup,
    handleContinue,
    handleRemoveSaved,
    handleBackToSetup,
    handleReshuffle,
    handleReplay,
    handleFinishToNewImage,
    handleHint,
    handleSpreadOverlaps,
    autoResolveOverlaps,
    handleToggleAutoResolve,
    handleCreateFrame,
    frameRenameDialog,
    confirmFrameRename,
    cancelFrameRename,
    minimapGeometry,
    minimapViewport,
    handleMinimapNavigate,
    zoomIn,
    zoomOut,
    fitAllPieces,
    confirmCancel,
    confirmAccept,
} = useJigsawGame({
    getCanvasHost: () => playViewRef.value?.getCanvasHost() ?? null,
})

function isTypingTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
}

/**
 * Ctrl+V 粘贴截图：只在首页/设置页生效，读取成功时复用与选择文件相同的上传流程。
 * 粘贴文字、链接或在拼图中按 Ctrl+V 都不拦截，不影响原有行为。
 */
function handlePaste(event: ClipboardEvent): void {
    if (event.defaultPrevented || loadingImage.value) {
        return
    }
    if (screen.value !== 'home' && screen.value !== 'setup') {
        return
    }
    if (isTypingTarget(event.target) || document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return
    }
    const file = clipboardImageFile(event.clipboardData)
    if (!file) {
        return
    }
    event.preventDefault()
    void chooseFile(file)
}

onMounted(() => window.addEventListener('paste', handlePaste))
onBeforeUnmount(() => window.removeEventListener('paste', handlePaste))
</script>

<template>
    <div class="app-shell">
        <IconSprite />
        <AppToast :toast="toast" />

        <HomeView
            v-if="screen === 'home'"
            :saved-summaries="savedSummaries"
            :loading="loadingImage"
            @choose-file="chooseFile"
            @choose-preset="choosePreset"
            @continue="handleContinue"
            @remove="handleRemoveSaved"
        />
        <SetupView
            v-else-if="screen === 'setup' && setupImage"
            v-model:target-count="targetCount"
            v-model:difficulty="difficulty"
            :image="setupImage"
            @back="leaveSetupToHome"
            @start="handleStartFromSetup"
        />
        <PlayView
            v-else-if="screen === 'play' && setupImage"
            ref="playViewRef"
            :image="setupImage"
            :difficulty="difficulty"
            :info="gameInfo"
            :minimap-geometry="minimapGeometry"
            :minimap-viewport="minimapViewport"
            :auto-resolve-overlaps="autoResolveOverlaps"
            :elapsed-ms="elapsedMs"
            :save-state="saveState"
            @back="handleBackToSetup"
            @hint="handleHint"
            @spread-overlaps="handleSpreadOverlaps"
            @toggle-auto-resolve="handleToggleAutoResolve"
            @minimap-navigate="handleMinimapNavigate"
            @create-frame="handleCreateFrame"
            @reshuffle="handleReshuffle"
            @zoom-in="zoomIn"
            @zoom-out="zoomOut"
            @fit-all="fitAllPieces"
        />

        <Transition name="fade">
            <LoadingOverlay v-if="loadingImage" :label="loadingLabel" />
        </Transition>

        <Transition name="fade">
            <ConfirmOverlay
                v-if="confirmDialog"
                :dialog="confirmDialog"
                @cancel="confirmCancel"
                @confirm="confirmAccept"
            />
        </Transition>

        <Transition name="modal">
            <FrameNameOverlay
                v-if="frameRenameDialog"
                :initial-name="frameRenameDialog.name"
                @confirm="confirmFrameRename"
                @cancel="cancelFrameRename"
            />
        </Transition>

        <Transition name="modal">
            <ResultOverlay
                v-if="complete && completion && setupImage"
                :image="setupImage"
                :result="completion"
                @replay="handleReplay"
                @change-image="handleFinishToNewImage"
            />
        </Transition>
    </div>
</template>
