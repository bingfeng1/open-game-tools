import { difficultyLabel } from './format'
import type { Difficulty } from './types'

export interface CompletionCardData {
    image: HTMLCanvasElement
    title: string
    elapsedMs: number
    total: number
    moves: number
    hints: number
    difficulty: Difficulty
    blindMode: boolean
}

const PAPER = '#f2eadb'
const INK = '#2f3a30'
const MUTED = '#7d6c57'
const GOLD = '#a36c31'
const GREEN = '#4c6750'

function roundedRect(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
): void {
    const r = Math.min(radius, width / 2, height / 2)
    context.beginPath()
    context.moveTo(x + r, y)
    context.arcTo(x + width, y, x + width, y + height, r)
    context.arcTo(x + width, y + height, x, y + height, r)
    context.arcTo(x, y + height, x, y, r)
    context.arcTo(x, y, x + width, y, r)
    context.closePath()
}

function formatDuration(milliseconds: number): string {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60
    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
        : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/** 用 Canvas 生成一张可下载的完成卡片 PNG（不依赖第三方库或网络）。 */
export async function createCompletionCardBlob(data: CompletionCardData): Promise<Blob> {
    const width = 1200
    const height = 1460
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
        throw new Error('浏览器不支持生成完成卡片')
    }

    context.fillStyle = PAPER
    context.fillRect(0, 0, width, height)
    context.strokeStyle = 'rgba(113, 84, 48, 0.22)'
    context.lineWidth = 3
    roundedRect(context, 28, 28, width - 56, height - 56, 26)
    context.stroke()

    context.fillStyle = GOLD
    context.fillRect(80, 74, 48, 5)
    context.font = '600 20px "Noto Sans SC", "Microsoft YaHei", sans-serif'
    context.fillText('拼图完成 · PUZZLE COMPLETE', 80, 132)
    context.fillStyle = INK
    context.font = '600 64px "Noto Serif SC", "Songti SC", "SimSun", serif'
    const title = data.title.length > 18 ? `${data.title.slice(0, 18)}…` : data.title
    context.fillText(title, 80, 215)

    const image = data.image
    const boxX = 80
    const boxY = 275
    const boxW = width - 160
    const boxH = 720
    const scale = Math.min(boxW / image.width, boxH / image.height)
    const drawW = image.width * scale
    const drawH = image.height * scale
    const drawX = boxX + (boxW - drawW) / 2
    const drawY = boxY + (boxH - drawH) / 2
    context.save()
    context.shadowColor = 'rgba(59, 42, 24, 0.28)'
    context.shadowBlur = 26
    context.shadowOffsetY = 12
    roundedRect(context, drawX, drawY, drawW, drawH, 12)
    context.fillStyle = '#f8f2e7'
    context.fill()
    context.restore()
    context.save()
    roundedRect(context, drawX, drawY, drawW, drawH, 12)
    context.clip()
    context.drawImage(image, drawX, drawY, drawW, drawH)
    context.restore()

    context.fillStyle = INK
    context.font = '600 30px "Noto Sans SC", "Microsoft YaHei", sans-serif'
    const tags = [difficultyLabel(data.difficulty), data.blindMode ? '盲拼模式' : '', `${data.total} 片`]
        .filter(Boolean)
        .join(' · ')
    context.fillText(tags, 80, 1092)
    context.strokeStyle = 'rgba(113, 84, 48, 0.2)'
    context.lineWidth = 2
    context.beginPath()
    context.moveTo(80, 1130)
    context.lineTo(width - 80, 1130)
    context.stroke()

    const stats: Array<{ label: string; value: string }> = [
        { label: '用时', value: formatDuration(data.elapsedMs) },
        { label: '步数', value: String(data.moves) },
        { label: '提示', value: String(data.hints) },
        { label: '拼块', value: String(data.total) },
    ]
    const cell = (width - 160) / stats.length
    stats.forEach((item, index) => {
        const x = 80 + cell * index
        context.fillStyle = MUTED
        context.font = '500 22px "Noto Sans SC", "Microsoft YaHei", sans-serif'
        context.fillText(item.label, x, 1190)
        context.fillStyle = INK
        context.font = '700 46px "Noto Serif SC", "Songti SC", "SimSun", serif'
        context.fillText(item.value, x, 1258)
    })

    context.fillStyle = GREEN
    context.font = '600 22px "Noto Sans SC", "Microsoft YaHei", sans-serif'
    context.fillText('慢慢来，也挺好。', 80, 1360)
    context.fillStyle = MUTED
    context.font = '500 18px "Noto Sans SC", "Microsoft YaHei", sans-serif'
    context.textAlign = 'right'
    context.fillText('OPEN GAME TOOLS · 本地拼图', width - 80, 1360)
    context.textAlign = 'left'

    return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) {
                resolve(blob)
            } else {
                reject(new Error('生成完成卡片失败'))
            }
        }, 'image/png')
    })
}

export function saveCompletionCard(blob: Blob, title: string): void {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${title || '拼图'} - 完成卡片.png`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
