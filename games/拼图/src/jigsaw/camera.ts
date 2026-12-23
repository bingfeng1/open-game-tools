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
        private readonly contentBounds: () => Rect | null,
        private readonly limits: CameraLimits = {},
    ) {}

    private padding(): number {
        const rect = this.viewport()
        return Math.max(22, Math.min(rect.width, rect.height) * 0.055)
    }

    scale(): number {
        return this.nodes[0]?.scaleX() || 1
    }

    fit(bounds: Rect): void {
        const rect = this.viewport()
        if (rect.width <= 1 || rect.height <= 1 || bounds.width <= 0 || bounds.height <= 0) {
            return
        }
        const padding = this.padding()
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

    /**
     * 标准“可滚动画布”的边界：
     * - 内容 + 固定屏幕边距在四个方向形成可视范围。
     * - 放大到内容某一维超出可见区时，可以在该方向平移，最多滚到只剩边距。
     * - 缩小到整个内容都进入边距内时，该方向只能居中，不能把内容拖出屏幕。
     * 栏左右侧另有世界分界线限制，作为额外的横向硬边界。
     */
    private clamp(): void {
        const rect = this.viewport()
        const scale = this.scale()
        const tx0 = this.nodes[0]?.x() ?? 0
        const ty0 = this.nodes[0]?.y() ?? 0
        const content = this.contentBounds()
        if (!content) {
            return
        }
        let tx = tx0
        let ty = ty0
        const margin = this.padding() / scale
        let allowedMinX = content.x - margin
        let allowedMaxX = content.x + content.width + margin
        const allowedMinY = content.y - margin
        const allowedMaxY = content.y + content.height + margin
        if (this.limits.maxVisibleX !== undefined) {
            allowedMaxX = Math.min(allowedMaxX, this.limits.maxVisibleX)
        }
        if (this.limits.minVisibleX !== undefined) {
            allowedMinX = Math.max(allowedMinX, this.limits.minVisibleX)
        }
        if (allowedMaxX < allowedMinX) {
            const center = (allowedMinX + allowedMaxX) / 2
            allowedMinX = center
            allowedMaxX = center
        }
        const worldWidth = rect.width / scale
        const spanX = allowedMaxX - allowedMinX
        if (worldWidth >= spanX) {
            // 内容装得下（或几乎装得下）：横向居中固定，不允许拖动。
            tx = rect.x + rect.width / 2 - (allowedMinX + spanX / 2) * scale
        } else {
            const left = (rect.x - tx) / scale
            if (left < allowedMinX) {
                tx = rect.x - allowedMinX * scale
            } else if (left + worldWidth > allowedMaxX) {
                tx = rect.x + rect.width - allowedMaxX * scale
            }
        }
        const worldHeight = rect.height / scale
        const spanY = allowedMaxY - allowedMinY
        if (worldHeight >= spanY) {
            ty = rect.y + rect.height / 2 - (allowedMinY + spanY / 2) * scale
        } else {
            const top = (rect.y - ty) / scale
            if (top < allowedMinY) {
                ty = rect.y - allowedMinY * scale
            } else if (top + worldHeight > allowedMaxY) {
                ty = rect.y + rect.height - allowedMaxY * scale
            }
        }
        for (const node of this.nodes) {
            node.position({ x: tx, y: ty })
        }
    }
}
