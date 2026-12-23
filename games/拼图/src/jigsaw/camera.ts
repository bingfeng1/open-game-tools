import type Konva from 'konva'
import type { Rect } from './types'

/** 拼图桌相机：适应全部、滚轮/按钮缩放，不涉及拼图规则。 */
export class PuzzleCamera {
    private minScale = 0.05
    private maxScale = 20

    constructor(private readonly stage: Konva.Stage) {}

    fit(bounds: Rect): void {
        const stageWidth = this.stage.width()
        const stageHeight = this.stage.height()
        if (stageWidth <= 1 || stageHeight <= 1 || bounds.width <= 0 || bounds.height <= 0) {
            return
        }
        const padding = Math.max(22, Math.min(stageWidth, stageHeight) * 0.055)
        const scale = Math.max(
            0.02,
            Math.min((stageWidth - padding * 2) / bounds.width, (stageHeight - padding * 2) / bounds.height),
        )
        this.stage.scale({ x: scale, y: scale })
        this.stage.position({
            x: (stageWidth - bounds.width * scale) / 2 - bounds.x * scale,
            y: (stageHeight - bounds.height * scale) / 2 - bounds.y * scale,
        })
        this.minScale = scale * 0.72
        this.maxScale = Math.max(2.6, scale * 8)
        this.stage.batchDraw()
    }

    /** 保持当前缩放，把世界坐标中的一点移到画布中心。 */
    centerOn(point: { x: number; y: number }): void {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
            return
        }
        const scale = this.stage.scaleX()
        this.stage.position({
            x: this.stage.width() / 2 - point.x * scale,
            y: this.stage.height() / 2 - point.y * scale,
        })
        this.stage.batchDraw()
    }

    zoomBy(factor: number): void {
        this.zoomAt({ x: this.stage.width() / 2, y: this.stage.height() / 2 }, factor)
    }

    zoomAt(pointer: { x: number; y: number }, factor: number): void {
        const oldScale = this.stage.scaleX()
        const newScale = Math.min(this.maxScale, Math.max(this.minScale, oldScale * factor))
        if (Math.abs(newScale - oldScale) < 1e-6) {
            return
        }
        const worldX = (pointer.x - this.stage.x()) / oldScale
        const worldY = (pointer.y - this.stage.y()) / oldScale
        this.stage.scale({ x: newScale, y: newScale })
        this.stage.position({
            x: pointer.x - worldX * newScale,
            y: pointer.y - worldY * newScale,
        })
        this.stage.batchDraw()
    }
}
