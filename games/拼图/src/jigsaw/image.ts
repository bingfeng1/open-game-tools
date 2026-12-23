import type { PresetDefinition } from './presets'
import type { Rect } from './types'

export const MAX_FILE_BYTES = 30 * 1024 * 1024
export const MAX_PIXELS = 60_000_000
export const MAX_WORKING_EDGE = 3840
export const PAPER_COLOR = '#f5efe5'

export interface LoadedImage {
    kind: 'preset' | 'custom'
    title: string
    presetId?: string
    originalWidth: number
    originalHeight: number
    width: number
    height: number
    canvas: HTMLCanvasElement
    previewUrl: string
    ownsPreviewUrl: boolean
    /** 自定义图的归一化 Blob，用于自动保存和恢复。 */
    blob?: Blob
}

interface NormalizedImage {
    canvas: HTMLCanvasElement
    width: number
    height: number
    originalWidth: number
    originalHeight: number
}

interface DecodedImage {
    source: CanvasImageSource
    width: number
    height: number
    release: () => void
}

export function releaseImagePreview(image: LoadedImage | null | undefined): void {
    if (image?.ownsPreviewUrl && image.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(image.previewUrl)
    }
}

export async function loadCustomFile(file: File): Promise<LoadedImage> {
    if (file.size > MAX_FILE_BYTES) {
        throw new Error('图片超过 30 MB，请先压缩后再试')
    }
    if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
        throw new Error('暂不支持 SVG，请换一张 JPG、PNG 或 WebP 图片')
    }
    if (file.type && !file.type.startsWith('image/')) {
        throw new Error('请选择一个图片文件')
    }

    const normalized = await normalizeImageBlob(file)
    const blob = await encodeNormalizedImage(normalized.canvas)
    const title = file.name.trim() || '我的图片'
    return {
        kind: 'custom',
        title,
        originalWidth: normalized.originalWidth,
        originalHeight: normalized.originalHeight,
        width: normalized.width,
        height: normalized.height,
        canvas: normalized.canvas,
        previewUrl: URL.createObjectURL(blob),
        ownsPreviewUrl: true,
        blob,
    }
}

export async function loadSavedCustomImage(blob: Blob, name: string): Promise<LoadedImage> {
    const normalized = await normalizeImageBlob(blob)
    return {
        kind: 'custom',
        title: name.trim() || '我的图片',
        originalWidth: normalized.originalWidth,
        originalHeight: normalized.originalHeight,
        width: normalized.width,
        height: normalized.height,
        canvas: normalized.canvas,
        previewUrl: URL.createObjectURL(blob),
        ownsPreviewUrl: true,
        blob,
    }
}

/** 把当前工作图按画布像素矩形裁剪，重新编码并返回新的自定义图片（可用于预设或上传图）。 */
export async function cropLoadedImage(image: LoadedImage, rect: Rect): Promise<LoadedImage> {
    const source = image.canvas
    const left = Math.max(0, Math.min(source.width - 1, Math.round(rect.x)))
    const top = Math.max(0, Math.min(source.height - 1, Math.round(rect.y)))
    const width = Math.max(1, Math.min(source.width - left, Math.round(rect.width)))
    const height = Math.max(1, Math.min(source.height - top, Math.round(rect.height)))
    if (width < 16 || height < 16) {
        throw new Error('裁剪范围太小，请至少保留 16×16 像素')
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
        throw new Error('浏览器不支持画布裁剪')
    }
    context.drawImage(source, left, top, width, height, 0, 0, width, height)
    const blob = await encodeNormalizedImage(canvas)
    return {
        kind: 'custom',
        title: image.title,
        originalWidth: width,
        originalHeight: height,
        width,
        height,
        canvas,
        previewUrl: URL.createObjectURL(blob),
        ownsPreviewUrl: true,
        blob,
    }
}

export async function loadPreset(preset: PresetDefinition): Promise<LoadedImage> {
    const response = await fetch(preset.url)
    if (!response.ok) {
        throw new Error('预设图片读取失败，请换一张图片')
    }
    const normalized = await normalizeImageBlob(await response.blob())
    return {
        kind: 'preset',
        title: preset.title,
        presetId: preset.id,
        originalWidth: preset.originalWidth,
        originalHeight: preset.originalHeight,
        width: normalized.width,
        height: normalized.height,
        canvas: normalized.canvas,
        previewUrl: preset.url,
        ownsPreviewUrl: false,
    }
}

/**
 * 解码上传或保存的图片，应用 EXIF 方向，限制最大像素，再等比缩到工作尺寸。
 * 透明区域铺在暖纸色上，避免拼图透明处露出画布背景。
 */
async function normalizeImageBlob(blob: Blob): Promise<NormalizedImage> {
    let decoded: DecodedImage
    try {
        decoded = await decodeImage(blob)
    } catch {
        throw new Error('无法读取这张图片，请换成 JPG、PNG、WebP 等常见格式')
    }

    try {
        if (decoded.width <= 0 || decoded.height <= 0) {
            throw new Error('图片尺寸无效')
        }
        if (decoded.width * decoded.height > MAX_PIXELS) {
            throw new Error('图片超过 6000 万像素，请先缩小后再试')
        }
        const scale = Math.min(1, MAX_WORKING_EDGE / Math.max(decoded.width, decoded.height))
        const width = Math.max(1, Math.round(decoded.width * scale))
        const height = Math.max(1, Math.round(decoded.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) {
            throw new Error('当前浏览器无法准备拼图画布')
        }
        context.fillStyle = PAPER_COLOR
        context.fillRect(0, 0, width, height)
        context.imageSmoothingEnabled = true
        context.imageSmoothingQuality = 'high'
        context.drawImage(decoded.source, 0, 0, decoded.width, decoded.height, 0, 0, width, height)
        return {
            canvas,
            width,
            height,
            originalWidth: decoded.width,
            originalHeight: decoded.height,
        }
    } finally {
        decoded.release()
    }
}

async function decodeImage(blob: Blob): Promise<DecodedImage> {
    if (typeof createImageBitmap === 'function') {
        try {
            const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
            return {
                source: bitmap,
                width: bitmap.width,
                height: bitmap.height,
                release: () => bitmap.close(),
            }
        } catch {
            // 某些格式或旧浏览器不支持 createImageBitmap 的选项，继续用 <img> 解码。
        }
    }

    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.decoding = 'async'
    try {
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve()
            image.onerror = () => reject(new Error('图片解码失败'))
            image.src = url
        })
        if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
            throw new Error('图片解码失败')
        }
        return {
            source: image,
            width: image.naturalWidth,
            height: image.naturalHeight,
            release: () => URL.revokeObjectURL(url),
        }
    } catch (error) {
        URL.revokeObjectURL(url)
        throw error
    }
}

async function encodeNormalizedImage(canvas: HTMLCanvasElement): Promise<Blob> {
    const candidates: Array<{ type: string; quality?: number }> = [
        { type: 'image/webp', quality: 0.9 },
        { type: 'image/jpeg', quality: 0.92 },
        { type: 'image/png' },
    ]
    for (const candidate of candidates) {
        const blob = await canvasToBlob(canvas, candidate.type, candidate.quality)
        if (blob) {
            return blob
        }
    }
    throw new Error('这张图片无法保存，请换一张试试')
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
    return new Promise((resolve) => {
        canvas.toBlob(resolve, type, quality)
    })
}
