import Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { PuzzleCamera } from './camera'
import type { JigsawEngine } from './engine'
import { applyGroupStyle, BASE_STROKE } from './sceneAppearance'
import type { DropOutcome, PlacedPiece, Point, PuzzleFrame, PuzzleGroup, Rect } from './types'

export type SceneAction = 'drag-start' | 'drop' | 'snap' | 'detach' | 'spread' | 'frame-move'

export interface SceneCallbacks {
    onSelect: (groupId: number | null) => void
    onAction: (action: SceneAction) => void
    onViewportChange: (viewport: Rect) => void
    onFrameRenameRequest: (frameId: number, name: string) => void
    onFrameDeleteRequest: (frameId: number) => void
    onFrameSpreadRequest: (frameId: number) => void
}

interface FrameView {
    background: Konva.Rect
    title: Konva.Group
}

interface FrameDragState {
    frameId: number
    startX: number
    startY: number
    title: Konva.Group
    background: Konva.Rect
    memberGroupIds: number[]
    frameX: number
    frameY: number
    dx: number
    dy: number
}

const FRAME_TITLE_HEIGHT = 26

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
    private readonly camera: PuzzleCamera
    private readonly groupViews = new Map<number, Konva.Group>()
    private readonly pieceNodes = new Map<number, Konva.Path>()
    private readonly frameBackdrop: Konva.Group
    private readonly frameLayer: Konva.Layer
    private readonly frameViews = new Map<number, FrameView>()
    private frameDrag: FrameDragState | null = null
    private readonly resizeObserver: ResizeObserver
    private readonly activeTweens: Konva.Tween[] = []
    private readonly useShapeCache: boolean
    private readonly cachePixelRatio: number
    private resizeAnimation = 0
    private busy = false
    private autoResolveOverlaps = false
    private destroyed = false
    private selectedGroupId: number | null = null
    private hintGroupIds = new Set<number>()
    private hintTimer: number | undefined
    private panCleanup: (() => void) | null = null

    constructor(container: HTMLDivElement, engine: JigsawEngine, image: HTMLCanvasElement, callbacks: SceneCallbacks) {
        this.container = container
        this.engine = engine
        this.image = image
        this.callbacks = callbacks
        // 实测即使 6–32 片，带纹理/阴影的矢量路径在连续平移时也可能掉帧；
        // 把每块预先栅格化成小位图，平移/缩放/拖动时只做贴图。
        this.useShapeCache = engine.total >= 6
        this.cachePixelRatio = Math.min(2, Math.max(1, window.devicePixelRatio || 1))

        const board = engine.board
        this.stage = new Konva.Stage({
            container,
            width: Math.max(1, container.clientWidth),
            height: Math.max(1, container.clientHeight),
        })
        this.camera = new PuzzleCamera(this.stage)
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
        this.frameBackdrop = new Konva.Group({ listening: false })
        this.layer.add(this.frameBackdrop)

        for (const group of engine.groups) {
            this.createGroupView(group)
        }

        this.frameLayer = new Konva.Layer({ listening: true })
        this.stage.add(this.frameLayer)
        this.syncFrames()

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
        if (!this.destroyed) {
            this.camera.fit(this.engine.getBounds())
            this.emitViewportChange()
        }
    }

    /**
     * 把全场互相压住的拼图组移开，再重新适配视野。
     * 返回移动的组数；没有重叠返回 0；吸附动画/场景销毁期间返回 null。
     */
    spreadOverlaps(): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        const before = this.capturePlacementSnapshot()
        return this.finishSpread(this.engine.spreadOverlappingGroups(), before)
    }

    /** 只整理指定命名分组内部的成员；框外拼图不参与，也不影响其他框。 */
    spreadFrameOverlaps(frameId: number): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        const before = this.capturePlacementSnapshot()
        return this.finishSpread(this.engine.spreadOverlappingGroupsInFrame(frameId), before)
    }

    setAutoResolveOverlaps(enabled: boolean): void {
        this.autoResolveOverlaps = enabled
    }

    /**
     * 打开自动去重叠开关时先清理一次全场已有重叠；返回被挪动的组数。
     * 没有重叠返回 0；正在播放其他动画或场景已销毁时返回 null。
     */
    enableAutoResolveOverlaps(): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        this.autoResolveOverlaps = true
        const before = this.capturePlacementSnapshot()
        const movedGroupIds = this.engine.resolveAllOverlapsToNearestFree()
        if (movedGroupIds.length === 0) {
            return 0
        }
        this.clearHint()
        for (const groupId of movedGroupIds) {
            const group = this.engine.getGroup(groupId)
            const view = this.groupViews.get(groupId)
            if (group && view) {
                view.position({ x: 0, y: 0 })
                this.applyPlacementsToShapes(group)
            }
        }
        this.syncFrames()
        // 最近空位整理只移动发生重叠的组；不要调用 fitAll，否则会把相机缩放/平移
        // 一起瞬间改掉，让用户觉得整个画面突然跳了一下。
        if (!this.animateGroupChanges(movedGroupIds, before, () => this.callbacks.onAction('spread'))) {
            this.callbacks.onAction('spread')
        }
        return movedGroupIds.length
    }

    private finishSpread(movedGroupIds: number[], before: Map<number, { x: number; y: number }>): number {
        if (movedGroupIds.length === 0) {
            return 0
        }
        this.clearHint()
        for (const groupId of movedGroupIds) {
            const group = this.engine.getGroup(groupId)
            const view = this.groupViews.get(groupId)
            if (group && view) {
                view.position({ x: 0, y: 0 })
                this.applyPlacementsToShapes(group)
            }
        }
        this.syncFrames()
        this.fitAll()
        if (!this.animateGroupChanges(movedGroupIds, before, () => this.callbacks.onAction('spread'))) {
            this.callbacks.onAction('spread')
        }
        return movedGroupIds.length
    }

    private capturePlacementSnapshot(): Map<number, { x: number; y: number }> {
        const snapshot = new Map<number, { x: number; y: number }>()
        for (const group of this.engine.groups) {
            for (const piece of group.pieces) {
                snapshot.set(piece.id, { x: piece.x, y: piece.y })
            }
        }
        return snapshot
    }

    /**
     * 引擎已经把拼图移到最终位置后，让相关分组节点从旧位置平滑补间到新位置。
     * 组内拼块形状已经是最终位置，视图偏移量从旧位置逐步回到 0。
     */
    private animateGroupChanges(
        movedGroupIds: number[],
        before: Map<number, { x: number; y: number }>,
        onDone: () => void,
    ): boolean {
        if (this.destroyed) {
            return false
        }
        const tasks: Array<{ view: Konva.Group; offsetX: number; offsetY: number }> = []
        for (const groupId of movedGroupIds) {
            const group = this.engine.getGroup(groupId)
            const view = this.groupViews.get(groupId)
            const firstPiece = group?.pieces[0]
            if (!group || !view || !firstPiece) {
                continue
            }
            const old = before.get(firstPiece.id)
            if (!old) {
                continue
            }
            const offsetX = old.x - firstPiece.x
            const offsetY = old.y - firstPiece.y
            if (Math.abs(offsetX) < 0.01 && Math.abs(offsetY) < 0.01) {
                continue
            }
            tasks.push({ view, offsetX, offsetY })
        }
        if (tasks.length === 0) {
            return false
        }
        this.busy = true
        this.activeTweens.length = 0
        let remaining = tasks.length
        for (const task of tasks) {
            task.view.position({ x: task.offsetX, y: task.offsetY })
            const tween = new Konva.Tween({
                node: task.view,
                duration: 0.24,
                easing: Konva.Easings.EaseOut,
                x: 0,
                y: 0,
                onFinish: () => {
                    task.view.position({ x: 0, y: 0 })
                    remaining -= 1
                    if (remaining === 0 && !this.destroyed) {
                        this.activeTweens.length = 0
                        this.busy = false
                        onDone()
                    }
                },
            })
            this.activeTweens.push(tween)
            tween.play()
        }
        return true
    }

    /**
     * 自动去重叠开启时，拖动落定后只检查本次移动过的组；如果它压住了别组，
     * 就把移动组挪到最近空位并播放补间动画。关闭时保持原流程。
     */
    private afterMove(movedGroupIds: number[], action: SceneAction): void {
        if (this.destroyed) {
            return
        }
        if (!this.autoResolveOverlaps) {
            this.callbacks.onAction(action)
            return
        }
        const before = this.capturePlacementSnapshot()
        const relocatedGroupIds = this.engine.resolveMovedGroupsToNearestFree(movedGroupIds)
        if (relocatedGroupIds.length === 0) {
            this.callbacks.onAction(action)
            return
        }
        this.clearHint()
        for (const groupId of relocatedGroupIds) {
            const group = this.engine.getGroup(groupId)
            const view = this.groupViews.get(groupId)
            if (group && view) {
                view.position({ x: 0, y: 0 })
                this.applyPlacementsToShapes(group)
            }
        }
        this.refreshFrameGeometry()
        if (!this.animateGroupChanges(relocatedGroupIds, before, () => this.callbacks.onAction(action))) {
            this.callbacks.onAction(action)
        }
    }

    zoomBy(factor: number): void {
        if (this.busy || this.destroyed) {
            return
        }
        this.camera.zoomBy(factor)
        this.emitViewportChange()
    }

    /** 小地图导航：保持当前缩放，把指定世界坐标移到视野中心。 */
    centerOnWorld(point: Point): void {
        if (this.busy || this.destroyed || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
            return
        }
        this.camera.centerOn(point)
        this.emitViewportChange()
    }

    private emitViewportChange(): void {
        if (this.destroyed) {
            return
        }
        this.updateFrameChromeScale()
        const scale = this.stage.scaleX() || 1
        this.callbacks.onViewportChange({
            x: -this.stage.x() / scale,
            y: -this.stage.y() / scale,
            width: this.stage.width() / scale,
            height: this.stage.height() / scale,
        })
    }

    /** 根据引擎里的分组框重建边框与标题栏（创建、删除、改名或移出重叠后调用）。 */
    syncFrames(): void {
        if (this.destroyed) {
            return
        }
        this.frameDrag = null
        for (const view of this.frameViews.values()) {
            view.background.destroy()
            view.title.destroy()
        }
        this.frameViews.clear()
        for (const frame of this.engine.frames) {
            this.createFrameView(frame)
        }
        this.updateFrameChromeScale()
        this.layer.batchDraw()
        this.frameLayer.batchDraw()
    }

    private createFrameView(frame: PuzzleFrame): void {
        const background = new Konva.Rect({
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
            fill: 'rgba(103, 132, 110, 0.075)',
            stroke: 'rgba(77, 107, 85, 0.6)',
            strokeWidth: 1.45,
            strokeScaleEnabled: false,
            dashEnabled: true,
            dash: [8, 6],
            cornerRadius: Math.min(frame.width, frame.height) * 0.035,
            listening: false,
            perfectDrawEnabled: false,
        })
        this.frameBackdrop.add(background)

        const title = new Konva.Group({ draggable: true, dragDistance: 2 })
        const measure = new Konva.Text({
            text: frame.name,
            fontSize: 12,
            fontStyle: '600',
            fontFamily: '"Noto Sans SC", "Microsoft YaHei", sans-serif',
        })
        const measuredWidth = measure.width()
        measure.destroy()
        const width = Math.min(320, Math.max(160, measuredWidth + 112))
        const titleBackground = new Konva.Rect({
            width,
            height: FRAME_TITLE_HEIGHT,
            fill: 'rgba(77, 103, 84, 0.96)',
            stroke: 'rgba(255, 255, 255, 0.24)',
            strokeWidth: 0.8,
            cornerRadius: 8,
            shadowColor: 'rgba(45, 37, 25, 0.28)',
            shadowBlur: 5,
            shadowOpacity: 0.35,
            shadowOffsetY: 2,
            perfectDrawEnabled: false,
        })
        const label = new Konva.Text({
            x: 11,
            y: 6,
            width: width - 104,
            height: 16,
            text: frame.name,
            fontSize: 12,
            fontStyle: '600',
            fontFamily: '"Noto Sans SC", "Microsoft YaHei", sans-serif',
            fill: '#f8f3e8',
            wrap: 'none',
            ellipsis: true,
            perfectDrawEnabled: false,
        })
        const action = new Konva.Group({ x: width - 86, y: 3 })
        action.add(
            new Konva.Rect({
                width: 54,
                height: 20,
                cornerRadius: 6,
                fill: 'rgba(255, 255, 255, 0.16)',
                stroke: 'rgba(255, 255, 255, 0.22)',
                strokeWidth: 0.7,
                perfectDrawEnabled: false,
            }),
        )
        action.add(
            new Konva.Text({
                x: 0,
                y: 4,
                width: 54,
                height: 13,
                align: 'center',
                text: '去重叠',
                fontSize: 10.5,
                fontStyle: '600',
                fontFamily: '"Noto Sans SC", "Microsoft YaHei", sans-serif',
                fill: '#f8f3e8',
                listening: false,
                perfectDrawEnabled: false,
            }),
        )
        action.on('mousedown', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
        })
        action.on('click', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            if (this.busy || this.destroyed) {
                return
            }
            this.callbacks.onFrameSpreadRequest(frame.id)
        })
        action.on('dblclick', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
        })
        const close = new Konva.Group({ x: width - 28, y: 0 })
        close.add(
            new Konva.Rect({
                width: 28,
                height: FRAME_TITLE_HEIGHT,
                fill: 'rgba(255, 255, 255, 0.001)',
                perfectDrawEnabled: false,
            }),
        )
        close.add(
            new Konva.Text({
                x: 9,
                y: 2,
                text: '×',
                fontSize: 17,
                fontFamily: 'sans-serif',
                fill: 'rgba(255, 255, 255, 0.74)',
                listening: false,
                perfectDrawEnabled: false,
            }),
        )
        close.on('mousedown', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
        })
        close.on('click', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            if (this.busy || this.destroyed) {
                return
            }
            this.callbacks.onFrameDeleteRequest(frame.id)
        })
        close.on('dblclick', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
        })
        title.add(titleBackground)
        title.add(label)
        title.add(action)
        title.add(close)
        this.frameLayer.add(title)

        const view: FrameView = { background, title }
        this.frameViews.set(frame.id, view)
        title.on('dragstart', () => this.handleFrameDragStart(frame.id, view))
        title.on('dragmove', () => this.handleFrameDragMove(frame.id, view))
        title.on('dragend', () => this.handleFrameDragEnd(frame.id))
        title.on('dblclick', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            if (this.busy || this.destroyed) {
                return
            }
            this.callbacks.onFrameRenameRequest(frame.id, frame.name)
        })
    }

    private updateFrameChromeScale(): void {
        const stageScale = this.stage.scaleX() || 1
        const inverse = 1 / stageScale
        for (const [frameId, view] of this.frameViews) {
            const frame = this.engine.getFrame(frameId)
            if (!frame) {
                continue
            }
            view.title.scale({ x: inverse, y: inverse })
            view.title.position({
                x: frame.x + 8 * inverse,
                y: frame.y - (FRAME_TITLE_HEIGHT + 7) * inverse,
            })
            view.background.dash([8 * inverse, 6 * inverse])
        }
    }

    /** 引擎自动收紧/扩大分组框后，只更新边框几何和标题位置，不销毁正在使用的标题节点。 */
    private refreshFrameGeometry(): void {
        for (const [frameId, view] of this.frameViews) {
            const frame = this.engine.getFrame(frameId)
            if (!frame) {
                continue
            }
            view.background.setAttrs({ x: frame.x, y: frame.y, width: frame.width, height: frame.height })
        }
        this.updateFrameChromeScale()
        this.layer.batchDraw()
        this.frameLayer.batchDraw()
    }

    private handleFrameDragStart(frameId: number, view: FrameView): void {
        const frame = this.engine.getFrame(frameId)
        if (this.busy || this.destroyed || !frame) {
            view.title.stopDrag()
            return
        }
        this.busy = true
        this.clearHint()
        this.frameDrag = {
            frameId,
            startX: view.title.x(),
            startY: view.title.y(),
            title: view.title,
            background: view.background,
            memberGroupIds: this.engine.getFrameMemberGroupIds(frameId),
            frameX: frame.x,
            frameY: frame.y,
            dx: 0,
            dy: 0,
        }
        this.callbacks.onAction('drag-start')
    }

    private handleFrameDragMove(frameId: number, view: FrameView): void {
        const drag = this.frameDrag
        if (!drag || drag.frameId !== frameId) {
            return
        }
        const dx = view.title.x() - drag.startX
        const dy = view.title.y() - drag.startY
        drag.dx = dx
        drag.dy = dy
        drag.background.position({ x: drag.frameX + dx, y: drag.frameY + dy })
        for (const groupId of drag.memberGroupIds) {
            this.groupViews.get(groupId)?.position({ x: dx, y: dy })
        }
        this.layer.batchDraw()
        this.frameLayer.batchDraw()
    }

    private handleFrameDragEnd(frameId: number): void {
        const drag = this.frameDrag
        if (!drag || drag.frameId !== frameId) {
            return
        }
        this.frameDrag = null
        const movedGroupIds = this.engine.moveFrameWithMembers(frameId, drag.dx, drag.dy)
        this.engine.registerMove()
        for (const groupId of movedGroupIds) {
            const group = this.engine.getGroup(groupId)
            const groupView = this.groupViews.get(groupId)
            if (group && groupView) {
                groupView.position({ x: 0, y: 0 })
                this.applyPlacementsToShapes(group)
            }
        }
        this.busy = false
        this.refreshFrameGeometry()
        this.afterMove(movedGroupIds, 'frame-move')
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
        this.frameDrag = null
        this.stage.destroy()
        this.groupViews.clear()
        this.pieceNodes.clear()
        this.frameViews.clear()
    }

    private createGroupView(group: PuzzleGroup): void {
        const node = new Konva.Group({
            id: `puzzle-group-${group.id}`,
            x: 0,
            y: 0,
            draggable: true,
            dragDistance: 2,
        })
        for (const placed of group.pieces) {
            node.add(this.createPieceShape(placed))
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
        node.on('dblclick', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            this.handleGroupDoubleClick(event)
        })

        this.layer.add(node)
        this.groupViews.set(group.id, node)
        this.refreshGroupStyle(group.id)
    }

    private createPieceShape(placed: PlacedPiece): Konva.Path {
        const piece = this.engine.board.pieces[placed.id]
        if (!piece) {
            throw new Error('拼块编号越界')
        }
        const shape = new Konva.Path({
            x: placed.x,
            y: placed.y,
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
        shape.setAttr('pieceId', placed.id)
        this.pieceNodes.set(placed.id, shape)
        return shape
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
        applyGroupStyle(view, this.hintGroupIds.has(groupId), this.selectedGroupId === groupId)
        if (this.useShapeCache) {
            for (const child of view.getChildren()) {
                child.cache({ pixelRatio: this.cachePixelRatio })
            }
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
        const dragX = node.x()
        const dragY = node.y()
        if (!Number.isFinite(dragX) || !Number.isFinite(dragY)) {
            return
        }
        this.engine.registerMove()
        const tolerance = this.snapToleranceWorld()
        const candidate = this.engine.planSnap(groupId, dragX, dragY, tolerance)
        if (!candidate) {
            this.engine.applyDrop(groupId, dragX, dragY, null)
            this.settleWithoutSnap(groupId, node)
            this.afterMove([groupId], 'drop')
            return
        }
        this.animateSnapDrop(groupId, node, dragX, dragY, candidate)
    }

    private snapToleranceWorld(): number {
        const board = this.engine.board
        const shortCell = Math.min(board.cellW, board.cellH)
        const screenPx = Math.min(16, Math.max(8, shortCell * this.stage.scaleX() * 0.22))
        return Math.min(screenPx / this.stage.scaleX(), shortCell * 0.25)
    }

    private animateSnapDrop(
        groupId: number,
        node: Konva.Group,
        dragX: number,
        dragY: number,
        candidate: { anchorGroupId: number; correctionX: number; correctionY: number },
    ): void {
        this.busy = true
        this.activeTweens.length = 0
        node.draggable(false)
        const tween = new Konva.Tween({
            node,
            duration: 0.14,
            easing: Konva.Easings.EaseOut,
            x: dragX + candidate.correctionX,
            y: dragY + candidate.correctionY,
            onFinish: () => {
                if (this.destroyed) {
                    return
                }
                this.activeTweens.length = 0
                const outcome = this.engine.applyDrop(
                    groupId,
                    dragX + candidate.correctionX,
                    dragY + candidate.correctionY,
                    candidate,
                )
                this.settleAfterDrop(outcome)
                this.busy = false
                this.afterMove([outcome.survivorId], 'snap')
            },
        })
        this.activeTweens.push(tween)
        tween.play()
    }

    private settleWithoutSnap(groupId: number, node: Konva.Group): void {
        node.position({ x: 0, y: 0 })
        const group = this.engine.getGroup(groupId)
        if (group) {
            this.applyPlacementsToShapes(group)
        }
        this.refreshFrameGeometry()
    }

    private settleAfterDrop(outcome: DropOutcome): void {
        const survivorView = this.groupViews.get(outcome.survivorId)
        if (!survivorView) {
            return
        }
        for (const absorbedId of outcome.absorbedIds) {
            const absorbedView = this.groupViews.get(absorbedId)
            if (!absorbedView) {
                continue
            }
            for (const child of absorbedView.getChildren().slice()) {
                child.moveTo(survivorView)
            }
            this.hintGroupIds.delete(absorbedId)
            this.groupViews.delete(absorbedId)
            absorbedView.destroy()
        }
        const merged = this.engine.getGroup(outcome.survivorId)
        if (merged) {
            this.applyPlacementsToShapes(merged)
        }
        survivorView.setAttrs({ x: 0, y: 0, draggable: true })
        survivorView.moveToTop()
        this.refreshGroupStyle(outcome.survivorId)
        this.refreshFrameGeometry()
    }

    private applyPlacementsToShapes(group: PuzzleGroup): void {
        for (const placed of group.pieces) {
            const shape = this.pieceNodes.get(placed.id)
            if (shape) {
                shape.x(placed.x)
                shape.y(placed.y)
            }
        }
    }

    private handleGroupDoubleClick(event: KonvaEventObject<MouseEvent>): void {
        if (this.busy || this.destroyed) {
            return
        }
        const pieceId = (event.target.attrs as { pieceId?: number }).pieceId
        if (pieceId === undefined) {
            return
        }
        const outcome = this.engine.detachPiece(pieceId)
        if (!outcome) {
            return
        }
        this.clearHint()
        const oldShape = this.pieceNodes.get(pieceId)
        if (oldShape) {
            oldShape.destroy()
            this.pieceNodes.delete(pieceId)
        }
        const newGroup = this.engine.getGroup(outcome.newGroupId)
        if (!newGroup) {
            return
        }
        this.createGroupView(newGroup)
        this.groupViews.get(outcome.newGroupId)?.moveToTop()
        this.setSelectedGroup(outcome.newGroupId)
        this.refreshFrameGeometry()
        this.callbacks.onAction('detach')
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
        this.camera.zoomAt(pointer, factor)
        this.emitViewportChange()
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
            this.emitViewportChange()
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
