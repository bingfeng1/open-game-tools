import type Konva from 'konva'
import type { Point, Rect } from './types'

const CAMERA_EDGE_MARGIN_PX = 16
/** 允许从“适应内容”的比例继续缩小到 20%（约 5 倍），避免只剩一两块时被卡在很大的一档。 */
const MIN_FIT_ZOOM_RATIO = 0.2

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
    ) {}

    private padding(): number {
        const rect = this.viewport()
        return Math.max(22, Math.min(rect.width, rect.height) * 0.055)
    }

    scale(): number {
        return this.nodes[0]?.scaleX() || 1
    }

    /** 只计算把 bounds 完整放进本栏所需的比例，不改变相机。 */
    fitScaleFor(bounds: Rect): number | null {
        const rect = this.viewport()
        if (rect.width <= 1 || rect.height <= 1 || bounds.width <= 0 || bounds.height <= 0) {
            return null
        }
        const padding = this.padding()
        return Math.max(
            0.02,
            Math.min((rect.width - padding * 2) / bounds.width, (rect.height - padding * 2) / bounds.height),
        )
    }

    /**
     * 适应 bounds。maxScale 用来限制“最多放大到多少”：只含一两块的分组托盘/待拼区
     * 用画框的适应比例作上限，避免继续时一两块拼图被放大到铺满整栏。
     */
    fit(bounds: Rect, options: { maxScale?: number } = {}): void {
        const rect = this.viewport()
        let scale = this.fitScaleFor(bounds)
        if (scale === null) {
            return
        }
        if (options.maxScale !== undefined && Number.isFinite(options.maxScale)) {
            scale = Math.min(scale, Math.max(0.02, options.maxScale))
        }
        this.minScale = Math.max(0.02, scale * MIN_FIT_ZOOM_RATIO)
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
     * 四向边界：
     * - 当内容 + 固定屏幕边距（16px）能完整装进该栏时，允许内容在留白范围内小范围挪动，
     *   但内容边缘最多到离栏边 16px 的位置就停住（始终完整可见）。
     * - 放大到内容装不下时，只允许滚动可视区，最多只能看到内容边缘外加 16px。
     * - 栏归属/跨栏落点仍由世界分界线和 handleGroupDrop 处理；相机只按本栏内容夹紧，
     *   所以左右两个方向都能在固定边距内自由挪动，又不会露出本栏之外的内容。
     */
    private clamp(): void {
        const rect = this.viewport()
        const scale = this.scale()
        const content = this.contentBounds()
        if (!content) {
            return
        }
        const padding = CAMERA_EDGE_MARGIN_PX
        let tx = this.nodes[0]?.x() ?? 0
        let ty = this.nodes[0]?.y() ?? 0

        let txMin: number
        let txMax: number
        const contentWidth = content.width * scale
        if (contentWidth + padding * 2 <= rect.width) {
            // 装得下：限制内容屏幕位置，使其边缘不越过固定边距。
            txMin = rect.x + padding - content.x * scale
            txMax = rect.x + rect.width - padding - (content.x + content.width) * scale
        } else {
            // 装不下：限制视口，最多滚动到内容边缘外加固定边距。
            txMin = rect.x + rect.width - padding - (content.x + content.width) * scale
            txMax = rect.x + padding - content.x * scale
        }
        if (txMin > txMax) {
            const center = (txMin + txMax) / 2
            txMin = center
            txMax = center
        }
        tx = Math.min(txMax, Math.max(txMin, tx))

        let tyMin: number
        let tyMax: number
        const contentHeight = content.height * scale
        if (contentHeight + padding * 2 <= rect.height) {
            tyMin = rect.y + padding - content.y * scale
            tyMax = rect.y + rect.height - padding - (content.y + content.height) * scale
        } else {
            tyMin = rect.y + rect.height - padding - (content.y + content.height) * scale
            tyMax = rect.y + padding - content.y * scale
        }
        if (tyMin > tyMax) {
            const center = (tyMin + tyMax) / 2
            tyMin = center
            tyMax = center
        }
        ty = Math.min(tyMax, Math.max(tyMin, ty))

        for (const node of this.nodes) {
            node.position({ x: tx, y: ty })
        }
    }

}
