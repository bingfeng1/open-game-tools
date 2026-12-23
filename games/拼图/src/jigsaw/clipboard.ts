/**
 * 从一次 paste 事件携带的剪贴板数据中取出图片，并统一命名为“剪贴板截图”。
 * 只接受浏览器明确标记为 image/* 的剪贴板项；文字、链接和 HTML 不会被当成图片。
 */
export function clipboardImageFile(data: DataTransfer | null): File | null {
    if (!data) {
        return null
    }
    const imageFiles: File[] = []
    for (const item of Array.from(data.items ?? [])) {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) {
            continue
        }
        const file = item.getAsFile()
        if (file) {
            imageFiles.push(file)
        }
    }
    if (imageFiles.length === 0) {
        for (const file of Array.from(data.files ?? [])) {
            if (file.type.startsWith('image/')) {
                imageFiles.push(file)
            }
        }
    }
    const image = imageFiles[0]
    if (!image) {
        return null
    }
    return new File([image], '剪贴板截图', {
        type: image.type || 'image/png',
        lastModified: Date.now(),
    })
}
