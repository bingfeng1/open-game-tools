import { ref, shallowRef } from 'vue'
import { describeError } from '../jigsaw/format'
import { getMaxPieces, recommendTarget } from '../jigsaw/grid'
import { cropLoadedImage, loadCustomFile, loadPreset, releaseImagePreview, type LoadedImage } from '../jigsaw/image'
import type { PresetDefinition } from '../jigsaw/presets'
import type { Rect } from '../jigsaw/types'

interface PuzzleImageOptions {
    canChoose: () => boolean
    onLoaded: () => void
    onError: (message: string) => void
}

/** 图片选择、加载指示和目标片数草稿，不涉及拼图裁剪或场景。 */
export function usePuzzleImage(options: PuzzleImageOptions) {
    const setupImage = shallowRef<LoadedImage | null>(null)
    const targetCount = ref(48)
    const loadingImage = ref(false)
    const loadingLabel = ref('')

    function clampTarget(value: number, image?: LoadedImage | null): number {
        const source = image ?? setupImage.value
        const maxPieces = source ? getMaxPieces(source.width, source.height) : 1500
        return Math.min(maxPieces, Math.max(6, Math.round(value)))
    }

    function adoptImage(image: LoadedImage, target: number): void {
        const previous = setupImage.value
        if (previous && previous !== image) {
            releaseImagePreview(previous)
        }
        setupImage.value = image
        targetCount.value = clampTarget(target, image)
    }

    function enterSetup(image: LoadedImage): void {
        adoptImage(image, recommendTarget(image.width, image.height))
        options.onLoaded()
    }

    async function chooseFile(file: File): Promise<void> {
        if (loadingImage.value || !options.canChoose()) {
            return
        }
        loadingImage.value = true
        loadingLabel.value = '正在读取图片…'
        try {
            enterSetup(await loadCustomFile(file))
        } catch (error) {
            options.onError(describeError(error))
        } finally {
            loadingImage.value = false
            loadingLabel.value = ''
        }
    }

    async function choosePreset(preset: PresetDefinition): Promise<void> {
        if (loadingImage.value || !options.canChoose()) {
            return
        }
        loadingImage.value = true
        loadingLabel.value = `正在打开「${preset.title}」…`
        try {
            enterSetup(await loadPreset(preset))
        } catch (error) {
            options.onError(describeError(error))
        } finally {
            loadingImage.value = false
            loadingLabel.value = ''
        }
    }

    async function cropImage(rect: Rect): Promise<void> {
        const current = setupImage.value
        if (loadingImage.value || !current) {
            return
        }
        loadingImage.value = true
        loadingLabel.value = '正在裁剪图片…'
        try {
            enterSetup(await cropLoadedImage(current, rect))
        } catch (error) {
            options.onError(describeError(error))
        } finally {
            loadingImage.value = false
            loadingLabel.value = ''
        }
    }

    function forgetImage(): void {
        const image = setupImage.value
        setupImage.value = null
        releaseImagePreview(image)
    }

    function dispose(): void {
        releaseImagePreview(setupImage.value)
        setupImage.value = null
    }

    return {
        setupImage,
        targetCount,
        loadingImage,
        loadingLabel,
        chooseFile,
        choosePreset,
        cropImage,
        adoptImage,
        forgetImage,
        dispose,
    }
}
