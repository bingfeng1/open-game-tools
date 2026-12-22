import Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import type { SnapOutcome, JigsawEngine } from './engine'
import type { PuzzleGroup } from './types'

export type SceneAction = 'drag-start' | 'drop' | 'snap'

export interface SceneCallbacks {
    onSelect: (groupId: number | null) => void
    onAction: (action: SceneAction) => void
}

const BASE_STROKE = 'rgba(43, 30, 18, 0.62)'
const SELECTED_STROKE = '#9e5729'
const HINT_STROKE = '#b97920'

/**
 * Konva 场景适配层：负责渲染、命中、拖拽生命周期、相机和选中/提示样式。
 * 分组、吸附、合并和进度全部由 JigsawEngine 决定，这里只做视图同步。
 */
export class PuzzleScene {
    private readonly container: HTMLDivElement
    private readonly stage: Konva.Stage
    private readonly layer: Konva.Layer
    private readonly boardFrame: Konva.Rect
    private readonly engine: JigsawEngine
    private readonly image: HTMLCanvasElement
    private readonly callbacks: SceneCallbacks
    private readonly groupViews = new Map<number, Konva.Group>()
    private readonly resizeObserver: ResizeObserver
    private readonly activeTweens: Konva.Tween[] = []
    private resizeAnimation = 0
    private busy = false
    private destroyed = false
    private selectedGroupId: number | null = null
    private hintGroupIds = new Set<number>()
    private hintTimer: number | undefined
    private panCleanup: (() => void) | null = null
    private minScale = 0.05
    private maxScale = 20

    constructor(container: HTMLDivElement, engine: JigsawEngine, image: HTMLCanvasElement, callbacks: SceneCallbacks) {
        this.container = container
        this.engine = engine
        this.image = image
        this.callbacks = callbacks

        const board = engine.board
        this.stage = new Konva.Stage({
            container,
            width: Math.max(1, container.clientWidth),
            height: Math.max(1, container.clientHeight),
        })
        this.layer = new Konva.Layer({ listening: true })
        this.stage.add(this.layer)

        this.boardFrame = new Konva.Rect({
            x: 0,
            y: 0,
            width: board.width,
            height: board.height,
            fill: 'rgba(253, 249, 241, 0.7)',
            stroke: 'rgba(92, 67, 40, 0.25)',
            strokeWidth: 1.5,
            strokeScaleEnabled: false,
            cornerRadius: Math.min(board.width, board.height) * 0.006,
            listening: false,
            perfectDrawEnabled: false,
            shadowColor: 'rgba(67, 44, 20, 0.3)',
            shadowBlur: 24,
            shadowOpacity: 0.32,
            shadowOffsetY: 8,
        })
        this.layer.add(this.boardFrame)

        for (const group of engine.groups) {
            this.createGroupView(group)
        }

        this.stage.on('wheel', this.handleWheel)
        this.stage.on('mousedown', this.handleStageMouseDown)

        this.resizeObserver = new ResizeObserver(() => {
            if (this.destroyed) {
                return
            }
            window.cancelAnimationFrame(this.resizeAnimation)
            this.resizeAnimation = window.requestAnimationFrame(() => {
                if (!this.destroyed) {
                    this.resizeStage()
                }
            })
        })
        this.resizeObserver.observe(container)

        this.fitAll()
    }

    /** 重新计算视图，使画框和所有拼图组都进入视野。 */
    fitAll(): void {
        if (this.destroyed) {
            return
        }
        const stageWidth = this.stage.width()
        const stageHeight = this.stage.height()
        if (stageWidth <= 1 || stageHeight <= 1) {
            return
        }
        const bounds = this.engine.getBounds()
        if (bounds.width <= 0 || bounds.height <= 0) {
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

    zoomBy(factor: number): void {
        if (this.busy || this.destroyed) {
            return
        }
        const pointer = { x: this.stage.width() / 2, y: this.stage.height() / 2 }
        this.zoomAt(pointer, factor)
    }

    /** 返回是否真的显示了提示（场景忙碌时不显示）。 */
    flashHint(groupIds: number[]): boolean {
        if (this.busy || this.destroyed) {
            return false
        }
        const visibleIds = groupIds.filter((groupId) => this.groupViews.has(groupId))
        if (visibleIds.length === 0) {
            return false
        }
        this.clearHint()
        this.hintGroupIds = new Set(visibleIds)
        for (const groupId of visibleIds) {
            this.refreshGroupStyle(groupId)
        }
        this.hintTimer = window.setTimeout(() => {
            this.hintTimer = undefined
            const oldIds = [...this.hintGroupIds]
            this.hintGroupIds.clear()
            for (const groupId of oldIds) {
                this.refreshGroupStyle(groupId)
            }
        }, 1600)
        return true
    }

    destroy(): void {
        if (this.destroyed) {
            return
        }
        this.destroyed = true
        window.cancelAnimationFrame(this.resizeAnimation)
        if (this.hintTimer !== undefined) {
            window.clearTimeout(this.hintTimer)
            this.hintTimer = undefined
        }
        this.panCleanup?.()
        this.panCleanup = null
        for (const tween of this.activeTweens) {
            tween.destroy()
        }
        this.activeTweens.length = 0
        this.resizeObserver.disconnect()
        this.stage.destroy()
        this.groupViews.clear()
    }

    private createGroupView(group: PuzzleGroup): void {
        const node = new Konva.Group({
            id: `puzzle-group-${group.id}`,
            x: group.x,
            y: group.y,
            draggable: true,
            dragDistance: 2,
        })
        for (const pieceId of group.pieceIds) {
            node.add(this.createPieceShape(pieceId))
        }

        node.on('mousedown', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            this.selectAndRaiseGroup(group.id)
        })
        node.on('dragstart', () => {
            if (this.busy) {
                node.stopDrag()
                return
            }
            this.clearHint()
            this.callbacks.onAction('drag-start')
        })
        node.on('dragend', () => {
            this.handleGroupDrop(group.id, node)
        })

        this.layer.add(node)
        this.groupViews.set(group.id, node)
        this.refreshGroupStyle(group.id)
    }

    private createPieceShape(pieceId: number): Konva.Path {
        const piece = this.engine.board.pieces[pieceId]
        if (!piece) {
            throw new Error('拼块编号越界')
        }
        return new Konva.Path({
            data: piece.pathData,
            fillPatternImage: this.image as unknown as HTMLImageElement,
            fillPatternRepeat: 'no-repeat',
            stroke: BASE_STROKE,
            strokeWidth: 1.1,
            strokeScaleEnabled: false,
            lineJoin: 'round',
            shadowColor: 'rgba(48, 32, 14, 0.4)',
            shadowBlur: 5,
            shadowOpacity: 0.38,
            shadowOffsetY: 2,
            shadowForStrokeEnabled: false,
            perfectDrawEnabled: false,
            listening: true,
        })
    }

    private selectAndRaiseGroup(groupId: number): void {
        if (this.busy || this.destroyed || !this.engine.getGroup(groupId)) {
            return
        }
        this.engine.bringToTop(groupId)
        const view = this.groupViews.get(groupId)
        view?.moveToTop()
        this.setSelectedGroup(groupId)
    }

    private setSelectedGroup(groupId: number | null): void {
        if (this.selectedGroupId === groupId) {
            return
        }
        const previous = this.selectedGroupId
        this.selectedGroupId = groupId
        if (previous !== null) {
            this.refreshGroupStyle(previous)
        }
        if (groupId !== null) {
            this.refreshGroupStyle(groupId)
        }
        this.callbacks.onSelect(groupId)
    }

    private refreshGroupStyle(groupId: number): void {
        const view = this.groupViews.get(groupId)
        if (!view) {
            return
        }
        const isHint = this.hintGroupIds.has(groupId)
        const isSelected = this.selectedGroupId === groupId
        const style = {
            stroke: isHint ? HINT_STROKE : isSelected ? SELECTED_STROKE : BASE_STROKE,
            strokeWidth: isHint ? 2.5 : isSelected ? 2 : 1.1,
            shadowColor: isHint
                ? 'rgba(185, 121, 32, 0.9)'
                : isSelected
                  ? 'rgba(120, 65, 24, 0.85)'
                  : 'rgba(48, 32, 14, 0.4)',
            shadowBlur: isHint ? 15 : isSelected ? 13 : 5,
            shadowOpacity: isHint ? 0.82 : isSelected ? 0.58 : 0.38,
            shadowOffsetY: isHint || isSelected ? 4 : 2,
        }
        for (const child of view.getChildren()) {
            child.setAttrs(style)
        }
        this.layer.batchDraw()
    }

    private clearHint(): void {
        if (this.hintTimer !== undefined) {
            window.clearTimeout(this.hintTimer)
            this.hintTimer = undefined
        }
        if (this.hintGroupIds.size === 0) {
            return
        }
        const oldIds = [...this.hintGroupIds]
        this.hintGroupIds.clear()
        for (const groupId of oldIds) {
            this.refreshGroupStyle(groupId)
        }
    }

    private handleGroupDrop(groupId: number, node: Konva.Group): void {
        if (this.destroyed || this.busy) {
            return
        }
        const x = node.x()
        const y = node.y()
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return
        }
        this.engine.setGroupPosition(groupId, x, y)
        this.engine.registerMove()
        const tolerance = this.snapToleranceWorld()
        const outcome = this.engine.trySnap(groupId, tolerance)
        if (!outcome.snapped) {
            this.callbacks.onAction('drop')
            return
        }
        this.animateSnap(outcome)
    }

    private snapToleranceWorld(): number {
        const board = this.engine.board
        const shortCell = Math.min(board.cellW, board.cellH)
        const screenPx = Math.min(16, Math.max(8, shortCell * this.stage.scaleX() * 0.22))
        return Math.min(screenPx / this.stage.scaleX(), shortCell * 0.25)
    }

    private animateSnap(outcome: SnapOutcome): void {
        const views: Konva.Group[] = []
        const survivor = this.groupViews.get(outcome.survivorId)
        if (survivor) {
            views.push(survivor)
        }
        for (const groupId of outcome.absorbedIds) {
            const view = this.groupViews.get(groupId)
            if (view) {
                views.push(view)
            }
        }
        if (views.length === 0) {
            this.callbacks.onAction('snap')
            return
        }

        this.busy = true
        this.activeTweens.length = 0
        for (const view of views) {
            view.draggable(false)
        }
        let remaining = views.length
        const onFinish = (): void => {
            remaining -= 1
            if (remaining > 0 || this.destroyed) {
                return
            }
            this.activeTweens.length = 0
            this.consolidateGroups(outcome)
            this.busy = false
            this.callbacks.onAction('snap')
        }
        for (const view of views) {
            const tween = new Konva.Tween({
                node: view,
                duration: 0.14,
                easing: Konva.Easings.EaseOut,
                x: outcome.targetX,
                y: outcome.targetY,
                onFinish,
            })
            this.activeTweens.push(tween)
            tween.play()
        }
    }

    private consolidateGroups(outcome: SnapOutcome): void {
        const survivorView = this.groupViews.get(outcome.survivorId)
        if (!survivorView) {
            return
        }
        for (const absorbedId of outcome.absorbedIds) {
            const absorbedView = this.groupViews.get(absorbedId)
            if (!absorbedView) {
                continue
            }
            const children = absorbedView.getChildren().slice()
            for (const child of children) {
                child.moveTo(survivorView)
            }
            this.hintGroupIds.delete(absorbedId)
            this.groupViews.delete(absorbedId)
            absorbedView.destroy()
        }
        survivorView.setAttrs({ x: outcome.targetX, y: outcome.targetY, draggable: true })
        survivorView.moveToTop()
        this.refreshGroupStyle(outcome.survivorId)
        this.layer.batchDraw()
    }

    private readonly handleWheel = (event: KonvaEventObject<WheelEvent>): void => {
        event.evt.preventDefault()
        if (this.busy || this.destroyed) {
            return
        }
        const pointer = this.stage.getPointerPosition()
        if (!pointer) {
            return
        }
        const factor = event.evt.deltaY > 0 ? 1 / 1.1 : 1.1
        this.zoomAt(pointer, factor)
    }

    private zoomAt(pointer: { x: number; y: number }, factor: number): void {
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

    private readonly handleStageMouseDown = (event: KonvaEventObject<MouseEvent>): void => {
        if (this.busy || this.destroyed) {
            return
        }
        if (event.evt.button !== 0 || event.target !== this.stage) {
            return
        }
        this.setSelectedGroup(null)
        this.beginPan(event.evt)
    }

    private beginPan(startEvent: MouseEvent): void {
        this.panCleanup?.()
        const startX = startEvent.clientX
        const startY = startEvent.clientY
        const stageX = this.stage.x()
        const stageY = this.stage.y()
        this.container.classList.add('is-panning')

        const onMove = (event: MouseEvent): void => {
            if (this.destroyed) {
                return
            }
            this.stage.position({
                x: stageX + event.clientX - startX,
                y: stageY + event.clientY - startY,
            })
            this.stage.batchDraw()
        }
        const onUp = (): void => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            this.container.classList.remove('is-panning')
            this.panCleanup = null
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
        this.panCleanup = () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            this.container.classList.remove('is-panning')
        }
    }

    private resizeStage(): void {
        const width = Math.max(1, this.container.clientWidth)
        const height = Math.max(1, this.container.clientHeight)
        if (width === this.stage.width() && height === this.stage.height()) {
            return
        }
        this.stage.size({ width, height })
        this.fitAll()
    }

}
