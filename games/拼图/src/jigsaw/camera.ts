import type Konva from 'konva'
import type { Point, Rect } from './types'

interface CameraLimits {
    /** 相机可见世界区域的左边界最小值；未设置则不限制。 */
    minVisibleX?: number
    /** 相机可见世界区域的右边界最大值；未设置则不限制。 */
    maxVisibleX?: number
}

/**
 * 单栏相机：控制一个或多个同变换的 Konva 视口组（拼图层与分组框标题层各有一个）。
 * 世界坐标到屏幕坐标的换算都相对 Stage 容器；stage 本身不再做平移缩放。
 */
export class PaneCamera {
    private minScale = 0.05
    private maxScale = 20

    constructor(
        private readonly nodes: readonly Konva.Group[],
        private readonly viewport: () => Rect,
        private readonly limits: CameraLimits = {},
    ) {}

    scale(): number {
        return this.nodes[0]?.scaleX() || 1
    }

    fit(bounds: Rect): void {
        const rect = this.viewport()
        if (rect.width <= 1 || rect.height <= 1 || bounds.width <= 0 || bounds.height <= 0) {
            return
        }
        const padding = Math.max(22, Math.min(rect.width, rect.height) * 0.055)
        const scale = Math.max(
            0.02,
            Math.min((rect.width - padding * 2) / bounds.width, (rect.height - padding * 2) / bounds.height),
        )
        this.minScale = scale * 0.72
        this.maxScale = Math.max(2.6, scale * 8)
        this.setTransform(
            rect.x + (rect.width - bounds.width * scale) / 2 - bounds.x * scale,
            rect.y + (rect.height - bounds.height * scale) / 2 - bounds.y * scale,
            scale,
        )
    }

    /** 保持当前缩放，把世界坐标中的点移到该栏屏幕中心。 */
    centerOn(point: Point): void {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
            return
        }
        const rect = this.viewport()
        const scale = this.scale()
        this.setTransform(rect.x + rect.width / 2 - point.x * scale, rect.y + rect.height / 2 - point.y * scale, scale)
    }

    zoomBy(factor: number): void {
        const rect = this.viewport()
        this.zoomAt({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, factor)
    }

    zoomAt(pointerStage: Point, factor: number): void {
        const oldScale = this.scale()
        const newScale = Math.min(this.maxScale, Math.max(this.minScale, oldScale * factor))
        if (Math.abs(newScale - oldScale) < 1e-6) {
            return
        }
        const tx = this.nodes[0]?.x() ?? 0
        const ty = this.nodes[0]?.y() ?? 0
        const worldX = (pointerStage.x - tx) / oldScale
        const worldY = (pointerStage.y - ty) / oldScale
        this.setTransform(pointerStage.x - worldX * newScale, pointerStage.y - worldY * newScale, newScale)
    }

    panByScreen(dx: number, dy: number): void {
        const tx = this.nodes[0]?.x() ?? 0
        const ty = this.nodes[0]?.y() ?? 0
        this.setTransform(tx + dx, ty + dy, this.scale())
    }

    toWorld(stagePoint: Point): Point {
        const scale = this.scale()
        const tx = this.nodes[0]?.x() ?? 0
        const ty = this.nodes[0]?.y() ?? 0
        return { x: (stagePoint.x - tx) / scale, y: (stagePoint.y - ty) / scale }
    }

    toStage(worldPoint: Point): Point {
        const scale = this.scale()
        const tx = this.nodes[0]?.x() ?? 0
        const ty = this.nodes[0]?.y() ?? 0
        return { x: tx + worldPoint.x * scale, y: ty + worldPoint.y * scale }
    }

    worldRect(): Rect {
        const rect = this.viewport()
        const scale = this.scale()
        const tx = this.nodes[0]?.x() ?? 0
        const ty = this.nodes[0]?.y() ?? 0
        return {
            x: (rect.x - tx) / scale,
            y: (rect.y - ty) / scale,
            width: rect.width / scale,
            height: rect.height / scale,
        }
    }

    /** 把当前相机变换复制到一个临时 Konva 组（例如跨栏拖动预览层）。 */
    copyTransformTo(node: Konva.Group): void {
        node.position({ x: this.nodes[0]?.x() ?? 0, y: this.nodes[0]?.y() ?? 0 })
        node.scale({ x: this.scale(), y: this.scale() })
    }

    batchDraw(): void {
        for (const node of this.nodes) {
            node.getLayer()?.batchDraw()
        }
    }

    private setTransform(x: number, y: number, scale: number): void {
        for (const node of this.nodes) {
            node.position({ x, y })
            node.scale({ x: scale, y: scale })
        }
        this.clamp()
        this.batchDraw()
    }

    private clamp(): void {
        const rect = this.viewport()
        const scale = this.scale()
        let tx = this.nodes[0]?.x() ?? 0
        let ty = this.nodes[0]?.y() ?? 0
        const worldLeft = (rect.x - tx) / scale
        const worldRight = (rect.x + rect.width - tx) / scale
        if (this.limits.maxVisibleX !== undefined && worldRight > this.limits.maxVisibleX) {
            tx = rect.x + rect.width - this.limits.maxVisibleX * scale
        }
        if (this.limits.minVisibleX !== undefined && worldLeft < this.limits.minVisibleX) {
            tx = rect.x - this.limits.minVisibleX * scale
        }
        for (const node of this.nodes) {
            node.position({ x: tx, y: ty })
        }
    }
}
