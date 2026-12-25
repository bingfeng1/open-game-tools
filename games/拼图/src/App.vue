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
    cropImage,
    leaveSetupToHome,
    handleStartFromSetup,
    handleContinue,
    handleRemoveSaved,
    handleBackToSetup,
    handleReplay,
    handleFinishToNewImage,
    handleHint,
    autoResolveOverlaps,
    handleToggleAutoResolve,
    scatterSide,
    handleArrangeScatter,
    handleSwapScatterSide,
    referenceOpacity,
    edgeMarksVisible,
    blindMode,
    handleSetReferenceOpacity,
    handleToggleEdgeMarks,
    viewLocked,
    handleToggleViewLock,
    cornerLock,
    handleToggleCornerLock,
    liveMode,
    handleToggleLiveMode,
    handleFindPieceByNumber,
    handleRotateSelected,
    canRotateSelected,
    handleFlipSelected,
    canFlipSelected,
    trayIds,
    handleAddGroupTray,
    handleRemoveGroupTray,
    frameRenameDialog,
    confirmFrameRename,
    cancelFrameRename,
    minimapGeometry,
    paneViewports,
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

function isEditableElement(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
}

/**
 * 拼图快捷键：←/A 逆时针、→/D 顺时针旋转选中组；↑/↓/W/S 左右镜像翻转（仅地狱）。
 * 输入控件、弹层、未选中组、按键重复都忽略；R 不再是快捷键。
 */
function handleKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
        return
    }
    if (screen.value !== 'play' || loadingImage.value) {
        return
    }
    const key = event.key
    const code = event.code
    const rotateLeft = key === 'ArrowLeft' || code === 'KeyA'
    const rotateRight = key === 'ArrowRight' || code === 'KeyD'
    const flip = key === 'ArrowUp' || key === 'ArrowDown' || code === 'KeyW' || code === 'KeyS'
    if (!rotateLeft && !rotateRight && !flip) {
        return
    }
    if (isEditableElement(event.target) || document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return
    }
    if (flip) {
        if (!canFlipSelected.value) {
            return
        }
        event.preventDefault()
        handleFlipSelected()
        return
    }
    if (!canRotateSelected.value) {
        return
    }
    event.preventDefault()
    handleRotateSelected(rotateRight ? 1 : -1)
}

onMounted(() => {
    window.addEventListener('paste', handlePaste)
    window.addEventListener('keydown', handleKeydown)
})
onBeforeUnmount(() => {
    window.removeEventListener('paste', handlePaste)
    window.removeEventListener('keydown', handleKeydown)
})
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
            v-model:blind-mode="blindMode"
            :image="setupImage"
            @back="leaveSetupToHome"
            @crop-image="cropImage"
            @start="handleStartFromSetup"
        />
        <PlayView
            v-else-if="screen === 'play' && setupImage"
            ref="playViewRef"
            :image="setupImage"
            :difficulty="difficulty"
            :info="gameInfo"
            :minimap-geometry="minimapGeometry"
            :pane-viewports="paneViewports"
            :auto-resolve-overlaps="autoResolveOverlaps"
            :can-rotate="canRotateSelected"
            :reference-opacity="referenceOpacity"
            :edge-marks-visible="edgeMarksVisible"
            :blind-mode="blindMode"
            :view-locked="viewLocked"
            :corner-lock="cornerLock"
            :live-mode="liveMode"
            :tray-ids="trayIds"
            :scatter-side="scatterSide"
            :elapsed-ms="elapsedMs"
            :save-state="saveState"
            @back="handleBackToSetup"
            @hint="handleHint"
            @toggle-auto-resolve="handleToggleAutoResolve"
            @arrange-scatter="handleArrangeScatter"
            @swap-scatter-side="handleSwapScatterSide"
            @rotate-selected="handleRotateSelected"
            @reference-opacity="handleSetReferenceOpacity"
            @toggle-edge-marks="handleToggleEdgeMarks"
            @toggle-view-lock="handleToggleViewLock"
            @toggle-corner-lock="handleToggleCornerLock"
            @toggle-live-mode="handleToggleLiveMode"
            @find-piece-by-number="handleFindPieceByNumber"
            @add-group-tray="handleAddGroupTray"
            @remove-group-tray="handleRemoveGroupTray"
            @minimap-navigate="handleMinimapNavigate"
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
                :difficulty="difficulty"
                :blind-mode="blindMode"
                @replay="handleReplay"
                @change-image="handleFinishToNewImage"
            />
        </Transition>
    </div>
</template>
