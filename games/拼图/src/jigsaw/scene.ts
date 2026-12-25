import Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { PaneCamera } from './camera'
import type { FrameSnapCandidate, JigsawEngine } from './engine'
import { applyGroupStyle, BASE_STROKE } from './sceneAppearance'
import { getWorkspacePaneBoundaryX } from './scatter'
import { edgeMarkKind, normalizeRotation, pieceGridCenter, placedShapeTransform, placedVisualBounds } from './rotation'
import type { DropOutcome, PaneId, PaneViewports, PlacedPiece, Point, PuzzleFrame, PuzzleGroup, Rect, ScatterOrientation } from './types'

export type SceneAction = 'drag-start' | 'drop' | 'snap' | 'detach' | 'spread' | 'frame-move' | 'rotate' | 'flip' | 'arrange'

export interface SceneCallbacks {
    onSelect: (groupId: number | null) => void
    onAction: (action: SceneAction) => void
    onViewportChange: (viewports: PaneViewports) => void
    onFrameRenameRequest: (frameId: number, name: string) => void
    onFrameDeleteRequest: (frameId: number) => void
    onFrameSpreadRequest: (frameId: number) => void
}

interface FrameView {
    background: Konva.Rect
    title: Konva.Group
    pane: PaneId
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
    pane: PaneId
    dxMin: number
    dxMax: number
    dx: number
    dy: number
}

interface PaneStage {
    id: PaneId
    clipPiece: Konva.Group
    pieceCamera: Konva.Group
    clipFrame: Konva.Group
    frameCamera: Konva.Group
    frameBackdrop: Konva.Group
    camera: PaneCamera
}

interface GroupDragState {
    groupId: number
    sourcePane: PaneId
    startWorld: Point
    lastPointer: Point
    lastPointerX: number
    lastDirectionX: number
}

const FRAME_TITLE_HEIGHT = 26
function unions(a: Rect | null, b: Rect): Rect {
    if (!a) {
        return { ...b }
    }
    const x = Math.min(a.x, b.x)
    const y = Math.min(a.y, b.y)
    return {
        x,
        y,
        width: Math.max(a.x + a.width, b.x + b.width) - x,
        height: Math.max(a.y + a.height, b.y + b.height) - y,
    }
}

/**
 * Konva 场景适配层：负责渲染、命中、拖拽生命周期、双栏相机和选中/提示样式。
 * 分组、吸附、合并和进度全部由 JigsawEngine 决定，这里只做视图同步。
 * 场景以“左拼图板 / 右待拼区”两栏显示同一个世界；每栏有独立相机，拼图按所在
 * 世界区域只挂在对应栏的视口里，跨栏拖动时暂时提升到最上层预览层。
 */
export class PuzzleScene {
    private readonly container: HTMLDivElement
    private readonly stage: Konva.Stage
    private readonly layer: Konva.Layer
    private readonly frameLayer: Konva.Layer
    private readonly dragLayer: Konva.Layer
    private readonly dragCamera: Konva.Group
    private readonly boardFrame: Konva.Rect
    private readonly referenceImage: Konva.Image
    private readonly pieceMarkers = new Map<number, Konva.Circle>()
    private referenceOpacity = 0.38
    private edgeMarksVisible = false
    private pendingMouseAction: { timer: ReturnType<typeof setTimeout>; groupId: number; at: number; kind: 'right' | 'middle'; reverse: boolean } | null = null
    private readonly engine: JigsawEngine
    private readonly image: HTMLCanvasElement
    private readonly callbacks: SceneCallbacks
    private readonly panes: Record<PaneId, PaneStage> = {}
    private paneElements: Record<PaneId, HTMLElement> = {}
    private readonly paneRects: Record<PaneId, Rect> = {}
    private paneIds: PaneId[] = []
    private readonly paneBoundaryX: number
    private readonly groupViews = new Map<number, Konva.Group>()
    private readonly pieceNodes = new Map<number, Konva.Path>()
    private readonly frameViews = new Map<number, FrameView>()
    private frameDrag: FrameDragState | null = null
    private groupDrag: GroupDragState | null = null
    private readonly resizeObserver: ResizeObserver
    private readonly activeTweens: Konva.Tween[] = []
    private readonly useShapeCache: boolean
    private readonly cachePixelRatio: number
    private resizeAnimation = 0
    private busy = false
    private autoResolveOverlaps = false
    private leftViewLocked = false
    private cornerLock = false
    private liveMode = false
    private numberByPieceId = new Map<number, number>()
    private pieceIdByNumber = new Map<number, number>()
    private searchHighlight: {
        overlay: Konva.Group
        view: Konva.Group
        timer: number
    } | null = null
    private destroyed = false
    private selectedGroupId: number | null = null
    private hintGroupIds = new Set<number>()
    private hintTimer: number | undefined
    private panCleanup: (() => void) | null = null
    private activePane: PaneId = 'left'

    constructor(container: HTMLDivElement, engine: JigsawEngine, image: HTMLCanvasElement, callbacks: SceneCallbacks) {
        this.container = container
        this.engine = engine
        this.image = image
        this.callbacks = callbacks
        this.useShapeCache = engine.total >= 6
        this.cachePixelRatio = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
        this.paneBoundaryX = getWorkspacePaneBoundaryX(engine.board)
        this.paneIds = this.measurePaneRects()

        this.stage = new Konva.Stage({
            container,
            width: Math.max(1, container.clientWidth),
            height: Math.max(1, container.clientHeight),
        })
        this.layer = new Konva.Layer({ listening: true })
        this.frameLayer = new Konva.Layer({ listening: true })
        this.dragLayer = new Konva.Layer({ listening: false })
        this.stage.add(this.layer)
        this.stage.add(this.frameLayer)
        this.stage.add(this.dragLayer)
        this.dragCamera = new Konva.Group()
        this.dragLayer.add(this.dragCamera)

        for (const id of this.paneIds) {
            this.panes[id] = this.buildPane(id)
        }

        const board = engine.board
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
        this.panes.left.pieceCamera.add(this.boardFrame)
        this.referenceImage = new Konva.Image({
            image: image as unknown as HTMLImageElement,
            x: 0,
            y: 0,
            width: board.width,
            height: board.height,
            opacity: this.referenceOpacity,
            listening: false,
            perfectDrawEnabled: false,
            visible: this.referenceOpacity > 0,
        })
        this.panes.left.pieceCamera.add(this.referenceImage)

        for (const group of engine.groups) {
            this.createGroupView(group)
        }
        this.syncFrames()

        this.container.addEventListener('contextmenu', this.preventContextMenu)
        this.stage.on('wheel', this.handleWheel)
        this.stage.on('mousedown', this.handleStageMouseDown)
        this.stage.on('mousemove', this.handleStageMouseMove)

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
        for (const el of Object.values(this.paneElements)) {
            this.resizeObserver.observe(el)
        }

        this.fitAll()
    }

    private buildPane(id: PaneId): PaneStage {
        const rect = this.paneRects[id]
        const clip = { x: rect.x, y: rect.y, width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
        const clipPiece = new Konva.Group({ clip: { ...clip } })
        const pieceCamera = new Konva.Group()
        clipPiece.add(pieceCamera)
        this.layer.add(clipPiece)
        const clipFrame = new Konva.Group({ clip: { ...clip } })
        const frameCamera = new Konva.Group()
        clipFrame.add(frameCamera)
        this.frameLayer.add(clipFrame)
        const frameBackdrop = new Konva.Group({ listening: false })
        pieceCamera.add(frameBackdrop)
        const camera = new PaneCamera(
            [pieceCamera, frameCamera],
            () => this.paneRects[id],
            () => this.getPaneContentBounds(id),
        )
        return { id, clipPiece, pieceCamera, clipFrame, frameCamera, frameBackdrop, camera }
    }

    /** 从 `[data-puzzle-pane]` 读取所有窗格屏幕矩形；窗格由 PlayView 的真实布局决定。 */
    private measurePaneRects(): PaneId[] {
        const root = this.container.getBoundingClientRect()
        const paneSearchRoot = this.container.parentElement ?? document
        const elements = Array.from(
            paneSearchRoot.querySelectorAll<HTMLElement>('[data-puzzle-pane]'),
        )
        const nextElements: Record<PaneId, HTMLElement> = {}
        const ids: PaneId[] = []
        for (const element of elements) {
            const id = element.dataset.puzzlePane
            if (!id || nextElements[id]) {
                continue
            }
            nextElements[id] = element
            ids.push(id)
            const rect = element.getBoundingClientRect()
            if (rect.width > 0 && rect.height > 0) {
                this.paneRects[id] = {
                    x: rect.left - root.left,
                    y: rect.top - root.top,
                    width: rect.width,
                    height: rect.height,
                }
            }
        }
        this.paneElements = nextElements
        return ids
    }

    /**
     * 托盘数量变化后同步场景：读取新的 DOM 窗格、创建/销毁对应相机，
     * 保留仍在的窗格相机，新托盘先复制右侧待拼区的相机视图。不重建拼图节点。
     */
    refreshPaneLayout(): void {
        if (this.destroyed) {
            return
        }
        const ids = this.measurePaneRects()
        const nextSet = new Set(ids)
        for (const id of Object.keys(this.panes)) {
            if (nextSet.has(id)) {
                continue
            }
            const removed = this.panes[id]!
            delete this.panes[id]
            for (const [groupId, view] of this.groupViews) {
                if (view.getParent() !== removed.pieceCamera && view.getParent() !== removed.frameCamera) {
                    continue
                }
                const group = this.engine.getGroup(groupId)
                const targetId = group ? this.getPaneForGroup(group) : 'right'
                const targetPane = (this.panes[targetId] ?? this.panes.right)?.pieceCamera
                if (targetPane) {
                    view.moveTo(targetPane)
                    view.position({ x: 0, y: 0 })
                }
            }
            removed.clipPiece.destroy()
            removed.clipFrame.destroy()
        }
        for (const id of ids) {
            if (!this.panes[id]) {
                const pane = this.buildPane(id)
                this.panes[id] = pane
                const right = this.panes.right
                if (right && id !== 'left' && id !== 'right') {
                    right.camera.copyTransformTo(pane.pieceCamera)
                    right.camera.copyTransformTo(pane.frameCamera)
                }
            }
        }
        this.paneIds = ids
        if (!this.panes[this.activePane]) {
            this.activePane = 'left'
        }
        this.resizeObserver.disconnect()
        this.resizeObserver.observe(this.container)
        for (const el of Object.values(this.paneElements)) {
            this.resizeObserver.observe(el)
        }
        this.syncAllGroupPanes()
        this.refreshFrameGeometry()
        this.emitViewportChange()
    }

    /** 参考底图透明度：0 隐藏，按 0–1 直接作用于左栏画框内的原图。盲拼模式传 0。 */
    setReferenceOpacity(opacity: number): void {
        this.referenceOpacity = Math.min(1, Math.max(0, opacity))
        this.referenceImage?.opacity(this.referenceOpacity)
        this.referenceImage?.visible(this.referenceOpacity > 0)
        this.layer.batchDraw()
    }

    /** 边块（金色）/角块（橙色）圆点标记的开关。 */
    setEdgeMarksVisible(visible: boolean): void {
        this.edgeMarksVisible = visible
        for (const marker of this.pieceMarkers.values()) {
            marker.visible(visible)
        }
        this.layer.batchDraw()
    }

    /** 翻转整个选中/点中的组（左右镜像）；只有地狱难度可用。计一步并保存。 */
    flipGroup(groupId: number): boolean {
        if (this.busy || this.destroyed || !this.engine.flipEnabled || this.groupHasLockedCorner(groupId)) {
            return false
        }
        this.clearSearchHighlight()
        if (!this.engine.flipGroup(groupId)) {
            return false
        }
        const group = this.engine.getGroup(groupId)
        if (group) {
            this.applyPlacementsToShapes(group)
        }
        this.callbacks.onAction('drag-start')
        this.engine.registerMove()
        this.refreshFrameGeometry()
        this.refreshGroupStyle(groupId)
        this.callbacks.onAction('flip')
        return true
    }

    private getGroupBounds(group: PuzzleGroup): Rect {
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const placed of group.pieces) {
            const piece = this.engine.board.pieces[placed.id]
            if (!piece) {
                continue
            }
            const bounds = placedVisualBounds(piece, placed, this.engine.board.cellW, this.engine.board.cellH)
            minX = Math.min(minX, bounds.x)
            minY = Math.min(minY, bounds.y)
            maxX = Math.max(maxX, bounds.x + bounds.width)
            maxY = Math.max(maxY, bounds.y + bounds.height)
        }
        if (!Number.isFinite(minX)) {
            return { x: 0, y: 0, width: 0, height: 0 }
        }
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }

    private getPaneForGroup(group: PuzzleGroup): PaneId {
        if (group.trayId && this.panes[group.trayId]) {
            return group.trayId
        }
        const bounds = this.getGroupBounds(group)
        return bounds.x + bounds.width / 2 < this.paneBoundaryX ? 'left' : 'right'
    }

    private getPaneContentBounds(paneId: PaneId): Rect | null {
        let bounds: Rect | null = paneId === 'left'
            ? { x: 0, y: 0, width: this.engine.board.width, height: this.engine.board.height }
            : null
        for (const group of this.engine.groups) {
            if (this.getPaneForGroup(group) !== paneId) {
                continue
            }
            bounds = unions(bounds, this.getGroupBounds(group))
        }
        return bounds
    }

    /**
     * 新局、继续、互换后重新适配各窗格：
     * 左上拼图板适应画框；待拼区适应自己的散落拼图（最多放大到画框的适配比例）；
     * 分组托盘适应自己的内容，最多放大到待拼区的适配比例（与待拼区拼块保持同样大小）。
     * 没有内容的待拼区/托盘复制参考窗格的相机，避免用默认 1:1 尺度把新拖入的拼图放得很大。
     */
    fitAll(): void {
        if (this.destroyed) {
            return
        }
        this.fitPaneToContent('left')
        if (!this.fitPaneToContent('right')) {
            this.copyPaneCamera('left', 'right')
        }
        for (const id of this.paneIds) {
            if (id === 'left' || id === 'right') {
                continue
            }
            if (!this.fitPaneToContent(id)) {
                this.copyPaneCamera('right', id)
            }
        }
        this.emitViewportChange()
    }

    /** 顶栏“适应当前栏”：只改变激活栏的相机，另一栏保持不动。 */
    fitActivePane(): void {
        if (this.destroyed) {
            return
        }
        this.fitPaneToContent(this.activePane)
        this.emitViewportChange()
    }

    /**
     * “整理”按钮：把待拼区里散落的组重排成当前方向的紧凑网格，并播放补间。
     * 返回参与重排的组数；待拼区为空返回 0；忙碌/场景销毁期间返回 null。
     */
    arrangeScatter(orientation: ScatterOrientation): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        this.clearSearchHighlight()
        const before = this.capturePlacementSnapshot()
        const groupIds = this.engine.rearrangeScatterGroups(orientation, this.paneBoundaryX)
        if (groupIds.length === 0) {
            return 0
        }
        this.clearHint()
        for (const groupId of groupIds) {
            const group = this.engine.getGroup(groupId)
            const view = this.groupViews.get(groupId)
            if (group && view) {
                view.position({ x: 0, y: 0 })
                this.applyPlacementsToShapes(group)
            }
        }
        this.refreshFrameGeometry()
        this.fitPane('right')
        if (!this.animateGroupChanges(groupIds, before, () => this.callbacks.onAction('arrange'))) {
            this.callbacks.onAction('arrange')
        }
        return groupIds.length
    }

    private fitPane(paneId: PaneId): void {
        this.fitPaneToContent(paneId)
        this.emitViewportChange()
    }

    /** 左上画框完整适配到本栏的比例，作为其它窗格“正常大小”的参考上限。 */
    private getBoardFitScale(): number | null {
        const board = this.engine.board
        return this.panes.left?.camera.fitScaleFor({ x: 0, y: 0, width: board.width, height: board.height }) ?? null
    }

    /** 待拼区内容本来的适配比例（以画框适配比例为上限）；待拼区为空时退回画框比例。 */
    private getRightFitScale(): number | null {
        const boardScale = this.getBoardFitScale()
        const bounds = this.getPaneContentBounds('right')
        const right = this.panes.right
        if (!bounds || !right) {
            return boardScale
        }
        const fitted = right.camera.fitScaleFor(bounds)
        if (fitted === null) {
            return boardScale
        }
        return boardScale === null ? fitted : Math.min(fitted, boardScale)
    }

    /**
     * 把窗格相机适配到自己的内容。待拼区最多放大到画框的适配比例；分组托盘最多放大到
     * 待拼区的适配比例。只剩一两块时不再把一块放大到铺满整栏（否则继续游戏一进来
     * 就特别大），仍可手动滚轮/按钮继续放大。返回是否真的适配了内容。
     */
    private fitPaneToContent(paneId: PaneId): boolean {
        const bounds = this.getPaneContentBounds(paneId)
        const pane = this.panes[paneId]
        if (!bounds || !pane) {
            return false
        }
        let maxScale: number | undefined
        if (paneId === 'right') {
            maxScale = this.getBoardFitScale() ?? undefined
        } else if (paneId !== 'left') {
            maxScale = this.getRightFitScale() ?? undefined
        }
        pane.camera.fit(bounds, { maxScale })
        return true
    }

    private copyPaneCamera(from: PaneId, to: PaneId): void {
        const source = this.panes[from]
        const target = this.panes[to]
        if (!source || !target) {
            return
        }
        source.camera.copyTransformTo(target.pieceCamera)
        source.camera.copyTransformTo(target.frameCamera)
    }

    /** 待拼区与分组区域互换、或其他只改变窗格屏幕位置的布局变化后，重新测量并适配所有窗格。 */
    relayoutPanes(): void {
        if (this.destroyed) {
            return
        }
        this.measurePaneRects()
        this.applyStageAndClipRects()
        this.fitAll()
    }

    /** 场景是否正在播放补间/整理动画，或已经销毁；供按钮 handler 提前拦截。 */
    get isBusy(): boolean {
        return this.busy || this.destroyed
    }

    /**
     * 把全场互相压住的拼图组移开，再重新适配视野。
     * 返回移动的组数；没有重叠返回 0；吸附动画/场景销毁期间返回 null。
     */
    spreadOverlaps(): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        this.clearSearchHighlight()
        const before = this.capturePlacementSnapshot()
        const allowed = new Set(
            this.engine.groups
                .filter((group) => this.getPaneForGroup(group) === this.activePane)
                .map((group) => group.id),
        )
        return this.finishSpread(this.engine.resolveAllOverlapsToNearestFree(this.paneBoundaryX, allowed), before)
    }

    /** 只整理指定命名分组内部的成员；框外拼图不参与，也不影响其他框。 */
    spreadFrameOverlaps(frameId: number): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        if (this.engine.getFrameMemberGroupIds(frameId).some((groupId) => this.groupHasLockedCorner(groupId))) {
            return null
        }
        this.clearSearchHighlight()
        const before = this.capturePlacementSnapshot()
        return this.finishSpread(this.engine.spreadOverlappingGroupsInFrame(frameId), before)
    }

    setAutoResolveOverlaps(enabled: boolean): void {
        this.autoResolveOverlaps = enabled
    }

    /**
     * 左上拼图区域的画面锁定：锁定后该窗格禁止拖动平移，
     * 滚轮缩放、缩放按钮/适应按钮和小地图之外的操作不受影响。
     */
    setLeftViewLocked(locked: boolean): void {
        this.leftViewLocked = locked
        if (locked && this.panCleanup) {
            this.panCleanup()
        }
    }

    /** 开启/关闭“锁定角块”：动态判定正确就位的角块，不持久化锁定名单。 */
    setCornerLock(enabled: boolean): void {
        this.cornerLock = enabled
    }

    /** 设置直播模式的随机编号（pieceId → 展示编号），同一局内保持稳定。 */
    setPieceNumbering(numbers: Map<number, number>): void {
        this.numberByPieceId = new Map(numbers)
        this.pieceIdByNumber = new Map()
        for (const [pieceId, number] of numbers) {
            this.pieceIdByNumber.set(number, pieceId)
        }
        this.syncLiveNumberLabels()
    }

    /** 直播模式只给未被吸附合并的散落单块显示随机编号。 */
    setLiveMode(enabled: boolean): void {
        if (this.liveMode === enabled) {
            return
        }
        this.liveMode = enabled
        if (!enabled) {
            this.clearSearchHighlight()
        }
        this.syncLiveNumberLabels()
    }

    /**
     * 查找编号：切到该拼块所属窗格并居中；若拼块在屏幕上太小，先放大到可辨认。
     * 返回 false 表示编号不存在。查找是主动操作，不受左上“锁定画面”影响。
     */
    focusPieceByNumber(number: number): boolean {
        if (this.destroyed) {
            return false
        }
        const pieceId = this.pieceIdByNumber.get(number)
        if (pieceId === undefined) {
            return false
        }
        const group = this.engine.getGroupForPiece(pieceId)
        if (!group) {
            return false
        }
        const placed = group.pieces.find((candidate) => candidate.id === pieceId)
        const piece = this.engine.board.pieces[pieceId]
        if (!placed || !piece) {
            return false
        }
        const paneId = this.getPaneForGroup(group)
        const pane = this.panes[paneId]
        if (!pane) {
            return false
        }
        const { cellW, cellH } = this.engine.board
        const center = pieceGridCenter(piece, cellW, cellH)
        center.x += placed.x
        center.y += placed.y
        const shortSide = Math.max(1, Math.min(cellW, cellH))
        const currentScreenSize = shortSide * pane.camera.scale()
        if (currentScreenSize < 64) {
            pane.camera.zoomBy(64 / currentScreenSize)
        }
        pane.camera.centerOn(center)
        this.activePane = paneId
        this.emitViewportChange()
        this.showSearchHighlight(group.id, number, center)
        return true
    }

    private syncLiveNumberLabels(): void {
        if (this.destroyed) {
            return
        }
        for (const [groupId, view] of this.groupViews) {
            const group = this.engine.getGroup(groupId)
            const labels = view
                .getChildren()
                .filter((child) => (child.attrs as { pieceNumberLabel?: boolean }).pieceNumberLabel)
            const shouldShow = this.liveMode && group?.pieces.length === 1
            if (!shouldShow) {
                for (const label of labels) {
                    label.destroy()
                }
                continue
            }
            if (labels.length > 0) {
                continue
            }
            const placed = group.pieces[0]
            if (!placed) {
                continue
            }
            const label = this.createNumberLabel(placed.id)
            if (label) {
                view.add(label)
                label.moveToTop()
            }
        }
        this.layer.batchDraw()
    }

    private createNumberLabel(pieceId: number): Konva.Text | null {
        const number = this.numberByPieceId.get(pieceId)
        const group = this.engine.getGroupForPiece(pieceId)
        const piece = this.engine.board.pieces[pieceId]
        if (number === undefined || !group || !piece) {
            return null
        }
        const placed = group.pieces.find((candidate) => candidate.id === pieceId)
        if (!placed) {
            return null
        }
        const { cellW, cellH } = this.engine.board
        const shortSide = Math.max(1, Math.min(cellW, cellH))
        const fontSize = Math.max(8, shortSide * 0.28)
        const center = pieceGridCenter(piece, cellW, cellH)
        center.x += placed.x
        center.y += placed.y
        const label = this.createNumberText(
            String(number),
            center.x,
            center.y,
            fontSize,
            fontSize * Math.max(1.45, String(number).length * 0.72),
            fontSize * 1.4,
            'rgba(255, 252, 243, 0.84)',
            Math.max(2, fontSize * 0.16),
            'rgba(72, 219, 255, 0.95)',
            Math.max(10, fontSize * 0.65),
        )
        label.setAttrs({ noGroupStyle: true, pieceNumberLabel: true, pieceId })
        return label
    }

    private createNumberText(
        text: string,
        x: number,
        y: number,
        fontSize: number,
        width: number,
        height: number,
        fill: string,
        strokeWidth: number,
        shadowColor: string,
        shadowBlur: number,
    ): Konva.Text {
        return new Konva.Text({
            x,
            y,
            width,
            height,
            offsetX: width / 2,
            offsetY: height / 2,
            text,
            align: 'center',
            verticalAlign: 'middle',
            fontFamily: 'Arial, "Helvetica Neue", sans-serif',
            fontStyle: 'bold',
            fontSize,
            fill,
            stroke: 'rgba(20, 15, 10, 0.8)',
            strokeWidth,
            fillAfterStrokeEnabled: true,
            shadowColor,
            shadowBlur,
            shadowOpacity: 0.96,
            shadowForStrokeEnabled: false,
            listening: false,
            perfectDrawEnabled: false,
        })
    }

    private showSearchHighlight(groupId: number, number: number, center: Point): void {
        this.clearSearchHighlight()
        const view = this.groupViews.get(groupId)
        if (!view) {
            return
        }
        const { cellW, cellH } = this.engine.board
        const shortSide = Math.max(1, Math.min(cellW, cellH))
        const radius = Math.max(cellW, cellH) * 0.56
        const overlay = new Konva.Group({ listening: false })
        overlay.setAttr('noGroupStyle', true)
        const ring = new Konva.Circle({
            x: center.x,
            y: center.y,
            radius,
            fillEnabled: false,
            stroke: 'rgba(255, 235, 102, 0.98)',
            strokeWidth: Math.max(3.2, shortSide * 0.055),
            shadowColor: 'rgba(62, 226, 255, 0.98)',
            shadowBlur: Math.max(16, shortSide * 0.36),
            shadowOpacity: 1,
            shadowForStrokeEnabled: true,
            listening: false,
            perfectDrawEnabled: false,
        })
        const innerRing = new Konva.Circle({
            x: center.x,
            y: center.y,
            radius: Math.max(1, radius - Math.max(5, shortSide * 0.09)),
            fillEnabled: false,
            stroke: 'rgba(255, 255, 255, 0.96)',
            strokeWidth: Math.max(1.6, shortSide * 0.025),
            listening: false,
            perfectDrawEnabled: false,
        })
        const badgeText = String(number)
        const fontSize = Math.max(20, shortSide * 0.5)
        const badge = this.createNumberText(
            badgeText,
            center.x,
            center.y - radius - fontSize * 0.95,
            fontSize,
            fontSize * Math.max(1.45, badgeText.length * 0.72),
            fontSize * 1.4,
            '#fffdf4',
            Math.max(3, fontSize * 0.16),
            'rgba(62, 226, 255, 0.98)',
            Math.max(18, fontSize * 0.8),
        )
        badge.setAttrs({ noGroupStyle: true, searchHighlight: true })
        overlay.add(ring, innerRing, badge)
        view.add(overlay)
        overlay.moveToTop()
        this.layer.batchDraw()
        const timer = window.setTimeout(() => {
            if (this.searchHighlight?.overlay === overlay) {
                this.clearSearchHighlight()
            }
        }, 4200)
        this.searchHighlight = { overlay, view, timer }
    }

    private clearSearchHighlight(): void {
        if (!this.searchHighlight) {
            return
        }
        window.clearTimeout(this.searchHighlight.timer)
        const overlay = this.searchHighlight.overlay
        this.searchHighlight = null
        if (overlay.getStage()) {
            overlay.destroy()
            this.layer.batchDraw()
        }
    }

    /**
     * 当前真正锁定的角块：原始外框角块、位于左上完成区、rotation=0、未翻转，
     * 且平移为 0（已在原图/画框对应角）。边块不会单独锁定。
     */
    private getLockedCornerPieceIds(): Set<number> {
        const locked = new Set<number>()
        if (!this.cornerLock || this.destroyed) {
            return locked
        }
        for (const group of this.engine.groups) {
            if (group.trayId || this.getPaneForGroup(group) !== 'left') {
                continue
            }
            for (const placed of group.pieces) {
                const piece = this.engine.board.pieces[placed.id]
                if (!piece || edgeMarkKind(piece) !== 'corner') {
                    continue
                }
                if (normalizeRotation(placed.rotation) !== 0 || placed.flipped) {
                    continue
                }
                if (Math.abs(placed.x) > 0.01 || Math.abs(placed.y) > 0.01) {
                    continue
                }
                locked.add(placed.id)
            }
        }
        return locked
    }

    private groupHasLockedCorner(groupId: number): boolean {
        const group = this.engine.getGroup(groupId)
        if (!group) {
            return false
        }
        const locked = this.getLockedCornerPieceIds()
        return locked.size > 0 && group.pieces.some((placed) => locked.has(placed.id))
    }

    /**
     * 打开自动去重叠开关时先清理一次全场已有重叠；返回被挪动的组数。
     * 没有重叠返回 0；正在播放其他动画或场景已销毁时返回 null。
     */
    enableAutoResolveOverlaps(): number | null {
        if (this.busy || this.destroyed) {
            return null
        }
        this.clearSearchHighlight()
        this.autoResolveOverlaps = true
        const before = this.capturePlacementSnapshot()
        const movedGroupIds: number[] = []
        for (const paneId of this.paneIds) {
            const allowed = new Set(
                this.engine.groups
                    .filter((group) => this.getPaneForGroup(group) === paneId && !this.groupHasLockedCorner(group.id))
                    .map((group) => group.id),
            )
            if (allowed.size > 0) {
                movedGroupIds.push(...this.engine.resolveAllOverlapsToNearestFree(this.paneBoundaryX, allowed))
            }
        }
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
        this.fitActivePane()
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
        const movableGroupIds = movedGroupIds.filter((groupId) => !this.groupHasLockedCorner(groupId))
        if (movableGroupIds.length === 0) {
            this.callbacks.onAction(action)
            return
        }
        const movedPanes = new Set(
            movableGroupIds
                .map((groupId) => this.engine.getGroup(groupId))
                .filter((group): group is NonNullable<typeof group> => Boolean(group))
                .map((group) => this.getPaneForGroup(group)),
        )
        const allowed = new Set(
            this.engine.groups
                .filter((group) => movedPanes.has(this.getPaneForGroup(group)))
                .map((group) => group.id),
        )
        const relocatedGroupIds = this.engine.resolveMovedGroupsToNearestFree(
            movableGroupIds,
            this.paneBoundaryX,
            allowed,
        )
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
        this.panes[this.activePane].camera.zoomBy(factor)
        this.emitViewportChange()
    }

    /** 小地图导航：保持当前缩放，根据世界坐标所在区域移动对应栏并把该栏设为激活栏。 */
    centerOnWorld(point: Point): void {
        if (this.busy || this.destroyed || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
            return
        }
        const containing = this.paneIds.filter((id) => {
            const rect = this.panes[id]?.camera.worldRect()
            return rect && point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height
        })
        // 画框右侧缓冲区变宽后左栏视口可能伸过分界线；按世界分区优先选对应栏，
        // 只有视口边缘都不包含该点时再退回原来的包含关系。
        const sided = containing.filter(
            (id) =>
                (id !== 'left' || point.x <= this.paneBoundaryX) &&
                (id !== 'right' || point.x >= this.paneBoundaryX),
        )
        const candidates = sided.length > 0 ? sided : containing
        const preferred = candidates.find((id) => id === this.activePane) ?? candidates[0]
        const paneId = preferred ?? (point.x < this.paneBoundaryX ? 'left' : 'right')
        if (!this.panes[paneId]) {
            return
        }
        if (paneId === 'left' && this.leftViewLocked) {
            return
        }
        this.activePane = paneId
        this.panes[paneId].camera.centerOn(point)
        this.emitViewportChange()
    }

    private setActivePane(paneId: PaneId): void {
        if (this.activePane === paneId) {
            return
        }
        this.activePane = paneId
        this.emitViewportChange()
    }

    private emitViewportChange(): void {
        if (this.destroyed) {
            return
        }
        this.updateFrameChromeScale()
        const panes: PaneViewports['panes'] = {}
        for (const id of this.paneIds) {
            const pane = this.panes[id]
            if (!pane) {
                continue
            }
            panes[id] = {
                viewport: pane.camera.worldRect(),
                screen: { ...this.paneRects[id]! },
            }
        }
        this.callbacks.onViewportChange({ panes, active: this.activePane })
    }

    /** 全部拼合正确时，只有整组位于左上完成区才算真正完成；托盘里拼好不结算。 */
    isCompletionInBoard(): boolean {
        if (this.destroyed || this.engine.groups.length !== 1) {
            return false
        }
        const group = this.engine.groups[0]
        if (!group || !this.engine.snapshot().complete) {
            return false
        }
        return this.getPaneForGroup(group) === 'left'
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
        const paneId: PaneId = frame.x + frame.width / 2 < this.paneBoundaryX ? 'left' : 'right'
        const pane = this.panes[paneId]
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
        pane.frameBackdrop.add(background)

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
            this.setActivePane(paneId)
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
        pane.frameCamera.add(title)

        const view: FrameView = { background, title, pane: paneId }
        this.frameViews.set(frame.id, view)
        title.on('mousedown', () => this.setActivePane(paneId))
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
        for (const [frameId, view] of this.frameViews) {
            const frame = this.engine.getFrame(frameId)
            if (!frame) {
                continue
            }
            const inverse = 1 / (this.panes[view.pane].camera.scale() || 1)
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
        this.syncAllGroupPanes()
        this.layer.batchDraw()
        this.frameLayer.batchDraw()
    }

    private handleFrameDragStart(frameId: number, view: FrameView): void {
        const frame = this.engine.getFrame(frameId)
        if (this.busy || this.destroyed || !frame) {
            view.title.stopDrag()
            return
        }
        const memberGroupIds = this.engine.getFrameMemberGroupIds(frameId)
        if (memberGroupIds.some((groupId) => this.groupHasLockedCorner(groupId))) {
            view.title.stopDrag()
            return
        }
        this.clearSearchHighlight()
        this.busy = true
        this.clearHint()
        this.setActivePane(view.pane)
        let contentLeft = frame.x
        let contentRight = frame.x + frame.width
        for (const groupId of memberGroupIds) {
            const group = this.engine.getGroup(groupId)
            if (group) {
                const bounds = this.getGroupBounds(group)
                contentLeft = Math.min(contentLeft, bounds.x)
                contentRight = Math.max(contentRight, bounds.x + bounds.width)
            }
        }
        this.frameDrag = {
            frameId,
            startX: view.title.x(),
            startY: view.title.y(),
            title: view.title,
            background: view.background,
            memberGroupIds,
            frameX: frame.x,
            frameY: frame.y,
            pane: view.pane,
            dxMin: view.pane === 'right' ? this.paneBoundaryX - contentLeft : -Infinity,
            dxMax: view.pane === 'left' ? this.paneBoundaryX - contentRight : Infinity,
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
        const rawDx = view.title.x() - drag.startX
        const dx = Math.min(drag.dxMax, Math.max(drag.dxMin, rawDx))
        const dy = view.title.y() - drag.startY
        view.title.position({ x: drag.startX + dx, y: drag.startY + dy })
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
        this.clearSearchHighlight()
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
        this.container.removeEventListener('contextmenu', this.preventContextMenu)
        if (this.pendingMouseAction) {
            clearTimeout(this.pendingMouseAction.timer)
            this.pendingMouseAction = null
        }
        this.frameDrag = null
        this.stage.destroy()
        this.groupViews.clear()
        this.pieceNodes.clear()
        this.pieceMarkers.clear()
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
        const { cellW, cellH } = this.engine.board
        for (const placed of group.pieces) {
            const piece = this.engine.board.pieces[placed.id]
            const kind = piece ? edgeMarkKind(piece) : null
            if (!piece || !kind) {
                continue
            }
            const gridCenter = pieceGridCenter(piece, cellW, cellH)
            const marker = new Konva.Circle({
                x: gridCenter.x + placed.x,
                y: gridCenter.y + placed.y,
                radius: Math.max(3.2, Math.min(cellW, cellH) * 0.085),
                fill: kind === 'corner' ? '#c45c28' : '#d6a43a',
                stroke: 'rgba(255, 250, 238, 0.95)',
                strokeWidth: 1.4,
                strokeScaleEnabled: false,
                listening: false,
                perfectDrawEnabled: false,
                visible: this.edgeMarksVisible,
            })
            marker.setAttr('edgeMarker', true)
            node.add(marker)
            this.pieceMarkers.set(placed.id, marker)
        }

        node.on('mousedown', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            if (event.evt.button === 1 || event.evt.button === 2) {
                this.handleMouseAction(event, group.id, event.evt.button === 1 ? 'middle' : 'right')
                return
            }
            if (event.evt.button !== 0) {
                return
            }
            this.setActivePane(this.getPaneForGroup(group))
            this.selectAndRaiseGroup(group.id)
        })
        node.on('dragstart', (event: KonvaEventObject<MouseEvent>) => {
            if (this.busy || this.groupHasLockedCorner(group.id)) {
                node.stopDrag()
                return
            }
            this.clearHint()
            this.callbacks.onAction('drag-start')
            this.beginGroupDrag(group.id, event)
        })
        node.on('dragmove', (event: KonvaEventObject<MouseEvent>) => {
            this.recordGroupDrag(event)
        })
        node.on('dragend', (event: KonvaEventObject<MouseEvent>) => {
            this.handleGroupDrop(group.id, node, event)
        })
        node.on('dblclick', (event: KonvaEventObject<MouseEvent>) => {
            event.cancelBubble = true
            if (event.evt.button !== 0) {
                return
            }
            this.handleGroupDoubleClick(event)
        })
        node.on('contextmenu', (event: KonvaEventObject<MouseEvent>) => {
            // 右键动作已在 mousedown 里按单击/双击判定；只阻止系统菜单。
            event.evt.preventDefault()
            event.cancelBubble = true
        })

        this.panes[this.getPaneForGroup(group)].pieceCamera.add(node)
        this.groupViews.set(group.id, node)
        this.refreshGroupStyle(group.id)
        this.syncLiveNumberLabels()
    }

    private syncGroupPane(groupId: number): void {
        const group = this.engine.getGroup(groupId)
        const view = this.groupViews.get(groupId)
        if (!group || !view) {
            return
        }
        const parent = view.getParent()
        const parentPane = this.paneIds.find((id) => this.panes[id]?.pieceCamera === parent)
        if (!parentPane) {
            return
        }
        const target = this.panes[this.getPaneForGroup(group)].pieceCamera
        if (parent !== target) {
            view.moveTo(target)
            view.position({ x: 0, y: 0 })
        }
    }

    private syncAllGroupPanes(): void {
        for (const group of this.engine.groups) {
            this.syncGroupPane(group.id)
        }
    }

    private stagePointerFromEvent(event: { clientX: number; clientY: number }): Point {
        const rect = this.container.getBoundingClientRect()
        return { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }

    private paneAtStagePoint(point: Point): PaneId | null {
        for (const id of this.paneIds) {
            const rect = this.paneRects[id]
            if (rect && point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height) {
                return id
            }
        }
        return null
    }

    /** 分隔条/边框上的落点归到最近的窗格，保持拖放永远有目标。 */
    private nearestPaneAtStagePoint(point: Point): PaneId | null {
        let bestId: PaneId | null = null
        let bestDistance = Number.POSITIVE_INFINITY
        for (const id of this.paneIds) {
            const rect = this.paneRects[id]
            if (!rect) {
                continue
            }
            const dx = point.x < rect.x ? rect.x - point.x : point.x > rect.x + rect.width ? point.x - (rect.x + rect.width) : 0
            const dy = point.y < rect.y ? rect.y - point.y : point.y > rect.y + rect.height ? point.y - (rect.y + rect.height) : 0
            const distance = dx * dx + dy * dy
            if (distance < bestDistance) {
                bestDistance = distance
                bestId = id
            }
        }
        return bestId
    }

    private beginGroupDrag(groupId: number, event: KonvaEventObject<MouseEvent>): void {
        const group = this.engine.getGroup(groupId)
        const view = this.groupViews.get(groupId)
        if (!group || !view) {
            return
        }
        this.clearSearchHighlight()
        const sourcePane = this.getPaneForGroup(group)
        const pointer = this.stagePointerFromEvent(event.evt)
        const sourceCamera = this.panes[sourcePane].camera
        this.activePane = sourcePane
        sourceCamera.copyTransformTo(this.dragCamera)
        view.moveTo(this.dragCamera)
        this.dragLayer.batchDraw()
        this.layer.batchDraw()
        this.groupDrag = {
            groupId,
            sourcePane,
            startWorld: sourceCamera.toWorld(pointer),
            lastPointer: pointer,
            lastPointerX: pointer.x,
            lastDirectionX: 0,
        }
        this.emitViewportChange()
    }

    private recordGroupDrag(event: KonvaEventObject<MouseEvent>): void {
        const drag = this.groupDrag
        if (!drag) {
            return
        }
        const pointer = this.stagePointerFromEvent(event.evt)
        const dx = pointer.x - drag.lastPointerX
        if (Math.abs(dx) > 0.5) {
            drag.lastDirectionX = dx
        }
        drag.lastPointer = pointer
        drag.lastPointerX = pointer.x
    }

    private createPieceShape(placed: PlacedPiece): Konva.Path {
        const piece = this.engine.board.pieces[placed.id]
        if (!piece) {
            throw new Error('拼块编号越界')
        }
        const transform = placedShapeTransform(piece, placed, this.engine.board.cellW, this.engine.board.cellH)
        const shape = new Konva.Path({
            x: transform.x,
            y: transform.y,
            rotation: transform.rotation,
            scaleX: transform.scaleX,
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
        this.setActivePane(this.getPaneForGroup(this.engine.getGroup(groupId)!))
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
                if (
                    (child.attrs as { edgeMarker?: boolean; noGroupStyle?: boolean }).edgeMarker ||
                    (child.attrs as { noGroupStyle?: boolean }).noGroupStyle
                ) {
                    continue
                }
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

    private handleGroupDrop(groupId: number, node: Konva.Group, event: KonvaEventObject<MouseEvent>): void {
        if (this.destroyed || this.busy) {
            return
        }
        const group = this.engine.getGroup(groupId)
        const drag = this.groupDrag
        this.groupDrag = null
        if (!group || !drag) {
            return
        }
        const pointer = event.evt ? this.stagePointerFromEvent(event.evt) : drag.lastPointer
        const rootWidth = this.container.clientWidth
        const rootHeight = this.container.clientHeight
        if (pointer.x < 0 || pointer.y < 0 || pointer.x > rootWidth || pointer.y > rootHeight) {
            this.cancelGroupDrag(groupId, node, drag.sourcePane)
            return
        }
        const baseBounds = this.getGroupBounds(group)
        const targetPane =
            this.paneAtStagePoint(pointer) ??
            this.nearestPaneAtStagePoint(pointer) ??
            drag.sourcePane
        if (!this.panes[targetPane]) {
            this.cancelGroupDrag(groupId, node, drag.sourcePane)
            return
        }
        const targetIsTray = targetPane !== 'left' && targetPane !== 'right'
        const targetCamera = this.panes[targetPane].camera
        const targetPointer = targetCamera.toWorld(pointer)
        let dragX = targetPointer.x - drag.startWorld.x
        let dragY = targetPointer.y - drag.startWorld.y
        // 只有上方完成区和右侧待拼区沿用世界 X 边界；下方托盘直接按目标相机落点。
        if (targetPane === 'left' && baseBounds.x + baseBounds.width + dragX > this.paneBoundaryX) {
            dragX -= baseBounds.x + baseBounds.width + dragX - this.paneBoundaryX
        } else if (targetPane === 'right' && baseBounds.x + dragX < this.paneBoundaryX) {
            dragX += this.paneBoundaryX - (baseBounds.x + dragX)
        }
        // 进入托盘就归属该托盘；拖回完成区/待拼区则回到由左右世界边界归类。
        group.trayId = targetIsTray ? targetPane : undefined
        const targetView = this.panes[targetPane]
        if (node.getParent() !== targetView.pieceCamera) {
            node.moveTo(targetView.pieceCamera)
        }
        node.position({ x: dragX, y: dragY })
        this.setActivePane(targetPane)
        this.layer.batchDraw()
        this.dragLayer.batchDraw()

        this.engine.registerMove()
        const tolerance = this.snapToleranceWorld(targetPane)
        const allowedAnchors = new Set(
            this.engine.groups
                .filter((candidate) => candidate.id !== groupId && this.getPaneForGroup(candidate) === targetPane)
                .map((candidate) => candidate.id),
        )
        const candidate = this.engine.planSnap(groupId, dragX, dragY, tolerance, allowedAnchors)
        if (candidate) {
            this.animateSnapDrop(groupId, node, dragX, dragY, candidate)
            return
        }
        const frameCandidate = targetPane === 'left'
            ? this.engine.planFrameSnap(groupId, dragX, dragY, tolerance)
            : null
        if (frameCandidate) {
            this.animateFrameSnapDrop(groupId, node, dragX, dragY, frameCandidate)
            return
        }
        this.engine.applyDrop(groupId, dragX, dragY, null)
        this.settleWithoutSnap(groupId, node)
        this.afterMove([groupId], 'drop')
    }

    private animateFrameSnapDrop(
        groupId: number,
        node: Konva.Group,
        dragX: number,
        dragY: number,
        candidate: FrameSnapCandidate,
    ): void {
        this.busy = true
        this.activeTweens.length = 0
        node.draggable(false)
        const targetX = dragX + candidate.correctionX
        const targetY = dragY + candidate.correctionY
        const tween = new Konva.Tween({
            node,
            duration: 0.14,
            easing: Konva.Easings.EaseOut,
            x: targetX,
            y: targetY,
            onFinish: () => {
                if (this.destroyed) {
                    return
                }
                this.activeTweens.length = 0
                const outcome = this.engine.applyDrop(groupId, targetX, targetY, null)
                this.settleAfterDrop(outcome)
                this.busy = false
                this.afterMove([outcome.survivorId], 'snap')
            },
        })
        this.activeTweens.push(tween)
        tween.play()
    }

    private cancelGroupDrag(groupId: number, node: Konva.Group, sourcePane: PaneId): void {
        const group = this.engine.getGroup(groupId)
        node.moveTo(this.panes[sourcePane].pieceCamera)
        node.position({ x: 0, y: 0 })
        if (group) {
            this.applyPlacementsToShapes(group)
        }
        this.layer.batchDraw()
        this.dragLayer.batchDraw()
    }

    private snapToleranceWorld(paneId: PaneId): number {
        const board = this.engine.board
        const shortCell = Math.min(board.cellW, board.cellH)
        const scale = this.panes[paneId].camera.scale()
        const screenPx = Math.min(16, Math.max(8, shortCell * scale * 0.22))
        return Math.min(screenPx / scale, shortCell * 0.25)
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
        this.syncGroupPane(groupId)
        this.refreshFrameGeometry()
    }

    private settleAfterDrop(outcome: DropOutcome): void {
        this.clearSearchHighlight()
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
        this.syncGroupPane(outcome.survivorId)
        this.refreshGroupStyle(outcome.survivorId)
        this.syncLiveNumberLabels()
        this.refreshFrameGeometry()
    }

    private applyPlacementsToShapes(group: PuzzleGroup): void {
        const { cellW, cellH } = this.engine.board
        for (const placed of group.pieces) {
            const shape = this.pieceNodes.get(placed.id)
            const piece = this.engine.board.pieces[placed.id]
            if (shape && piece) {
                shape.setAttrs(placedShapeTransform(piece, placed, cellW, cellH))
            }
            const marker = this.pieceMarkers.get(placed.id)
            if (marker && piece) {
                const gridCenter = pieceGridCenter(piece, cellW, cellH)
                marker.position({ x: gridCenter.x + placed.x, y: gridCenter.y + placed.y })
            }
        }
        const view = this.groupViews.get(group.id)
        if (view) {
            for (const child of view.getChildren()) {
                const attrs = child.attrs as { pieceNumberLabel?: boolean; pieceId?: number }
                if (!attrs.pieceNumberLabel || attrs.pieceId === undefined) {
                    continue
                }
                const placed = group.pieces.find((candidate) => candidate.id === attrs.pieceId)
                const piece = this.engine.board.pieces[attrs.pieceId]
                if (placed && piece) {
                    const gridCenter = pieceGridCenter(piece, cellW, cellH)
                    child.position({ x: gridCenter.x + placed.x, y: gridCenter.y + placed.y })
                }
            }
        }
    }

    private handleGroupDoubleClick(event: KonvaEventObject<MouseEvent>): void {
        if (this.busy || this.destroyed) {
            return
        }
        this.clearSearchHighlight()
        const pieceId = (event.target.attrs as { pieceId?: number }).pieceId
        if (pieceId === undefined) {
            return
        }
        // 已锁定的正确角块不能双击拆下；其他块（即使和锁定角同组）仍可拆下修正。
        if (this.getLockedCornerPieceIds().has(pieceId)) {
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
        const oldMarker = this.pieceMarkers.get(pieceId)
        if (oldMarker) {
            oldMarker.destroy()
            this.pieceMarkers.delete(pieceId)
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

    private readonly preventContextMenu = (event: MouseEvent): void => {
        event.preventDefault()
    }

    /**
     * 鼠标单击/双击判定（右键与中键共用）：第一次按下延迟 280ms 执行单击旋转；
     * 300ms 内同一组再次按下同一键视为双击，取消单击并翻转（只有地狱可翻转）。
     * 右键单击顺时针（Shift+右键逆时针）；中键单击逆时针。
     */
    private handleMouseAction(event: KonvaEventObject<MouseEvent>, groupId: number, kind: 'right' | 'middle'): void {
        event.evt.preventDefault()
        if (this.busy || this.destroyed || !this.engine.rotationEnabled) {
            return
        }
        const now = performance.now()
        const pending = this.pendingMouseAction
        if (pending && pending.kind === kind && pending.groupId === groupId && now - pending.at <= 300) {
            clearTimeout(pending.timer)
            this.pendingMouseAction = null
            this.performMouseFlip(groupId)
            return
        }
        if (pending) {
            clearTimeout(pending.timer)
            this.pendingMouseAction = null
            this.performMouseRotate(pending.groupId, pending.reverse)
        }
        const reverse = kind === 'middle' || event.evt.shiftKey
        const state = {
            groupId,
            kind,
            reverse,
            at: now,
            timer: setTimeout(() => {
                if (this.pendingMouseAction === state) {
                    this.pendingMouseAction = null
                    this.performMouseRotate(groupId, reverse)
                }
            }, 280),
        }
        this.pendingMouseAction = state
    }

    private performMouseRotate(groupId: number, reverse: boolean): void {
        if (this.busy || this.destroyed || !this.engine.rotationEnabled) {
            return
        }
        if (!this.engine.getGroup(groupId)) {
            return
        }
        this.selectAndRaiseGroup(groupId)
        this.rotateGroup(groupId, reverse ? -1 : 1)
    }

    private performMouseFlip(groupId: number): void {
        if (this.busy || this.destroyed || !this.engine.flipEnabled) {
            return
        }
        if (!this.engine.getGroup(groupId)) {
            return
        }
        this.selectAndRaiseGroup(groupId)
        this.flipGroup(groupId)
    }

    /** 右键顺时针 90°、Shift+右键逆时针；只有普通/困难模式可用。 */
    rotateGroup(groupId: number, direction: 1 | -1): boolean {
        if (this.busy || this.destroyed || !this.engine.rotationEnabled || this.groupHasLockedCorner(groupId)) {
            return false
        }
        this.clearSearchHighlight()
        if (!this.engine.rotateGroup(groupId, direction)) {
            return false
        }
        const group = this.engine.getGroup(groupId)
        if (group) {
            this.applyPlacementsToShapes(group)
        }
        this.callbacks.onAction('drag-start')
        this.engine.registerMove()
        this.refreshFrameGeometry()
        this.refreshGroupStyle(groupId)
        this.callbacks.onAction('rotate')
        return true
    }

    private readonly handleStageMouseMove = (): void => {
        if (this.destroyed) {
            return
        }
        const pointer = this.stage.getPointerPosition()
        if (!pointer) {
            return
        }
        const pane = this.paneAtStagePoint(pointer)
        if (pane) {
            this.setActivePane(pane)
        }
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
        const paneId = this.paneAtStagePoint(pointer)
        if (!paneId) {
            return
        }
        this.activePane = paneId
        const factor = event.evt.deltaY > 0 ? 1 / 1.1 : 1.1
        this.panes[paneId].camera.zoomAt(pointer, factor)
        this.emitViewportChange()
    }

    private readonly handleStageMouseDown = (event: KonvaEventObject<MouseEvent>): void => {
        if (this.busy || this.destroyed) {
            return
        }
        if (event.evt.button !== 0 || event.target !== this.stage) {
            return
        }
        const pointer = this.stage.getPointerPosition()
        if (!pointer) {
            return
        }
        const paneId = this.paneAtStagePoint(pointer)
        if (!paneId) {
            return
        }
        this.activePane = paneId
        this.setSelectedGroup(null)
        this.beginPan(event.evt, paneId)
    }

    private beginPan(startEvent: MouseEvent, paneId: PaneId): void {
        if (paneId === 'left' && this.leftViewLocked) {
            return
        }
        this.panCleanup?.()
        let lastX = startEvent.clientX
        let lastY = startEvent.clientY
        this.container.classList.add('is-panning')

        const onMove = (event: MouseEvent): void => {
            if (this.destroyed) {
                return
            }
            const dx = event.clientX - lastX
            const dy = event.clientY - lastY
            lastX = event.clientX
            lastY = event.clientY
            this.panes[paneId].camera.panByScreen(dx, dy)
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
        const oldCenters: Record<PaneId, Point> = {}
        for (const id of this.paneIds) {
            const pane = this.panes[id]
            if (!pane) {
                continue
            }
            const world = pane.camera.worldRect()
            oldCenters[id] = { x: world.x + world.width / 2, y: world.y + world.height / 2 }
        }
        this.measurePaneRects()
        this.applyStageAndClipRects()
        for (const id of this.paneIds) {
            const pane = this.panes[id]
            if (pane && oldCenters[id]) {
                pane.camera.centerOn(oldCenters[id])
            }
        }
        this.emitViewportChange()
    }

    private applyStageAndClipRects(): void {
        const width = Math.max(1, this.container.clientWidth)
        const height = Math.max(1, this.container.clientHeight)
        if (width !== this.stage.width() || height !== this.stage.height()) {
            this.stage.size({ width, height })
        }
        for (const id of this.paneIds) {
            const pane = this.panes[id]
            const rect = this.paneRects[id]
            if (!pane || !rect) {
                continue
            }
            const clip = { x: rect.x, y: rect.y, width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
            pane.clipPiece.setAttrs({ clip: { ...clip } })
            pane.clipFrame.setAttrs({ clip: { ...clip } })
            pane.camera.batchDraw()
        }
    }

}
