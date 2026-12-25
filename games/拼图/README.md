# 拼图开发导航

> 面向后续人类与 AI 开发者的文件地图、关键不变量和改动清单。
> 当前核心功能在 2026-12-23 已验收稳定：上传 / 预设 / Ctrl+V 粘贴截图、双栏独立视口、命名分组、移出重叠、自动整理、小地图、多局暂存，以及三档难度（简单无旋转、普通带旋转、困难带旋转与错误咬合）。

需求的完整来源是 [设计规格](../../docs/superpowers/specs/2026-12-22-jigsaw-design.md)，每次增量的原因和验证记录见 [实现计划](../../docs/superpowers/plans/2026-12-22-jigsaw.md)。本文件只做代码导航，避免和规格重复。

## 先看这里

```powershell
# 仓库根目录
pnpm run dev:拼图              # Vite 开发服务器
pnpm run build:拼图            # 类型检查 + 单文件构建
pnpm --filter @open-game-tools/jigsaw exec vue-tsc --noEmit -p tsconfig.json
```

- 没有自动化测试框架、Lint 或 CI。改引擎/几何逻辑时常用临时 `esbuild + node` 脚本做纯模型自测，跑完删除，不提交。
- 构建产物是 `result/拼图/index.html`，随源码提交；不要手改，统一用 `pnpm run build:拼图` 生成。
- 构建时 `vite.config.base.ts` 会自动把 `TEMP` / `TMP` 指向 `games/拼图/node_modules/.cache/esbuild-temp`，避免 Windows 系统 `%TEMP%` 瞬时占用导致 esbuild 清理临时文件失败。不要删掉这个修复。
- 用户未提交的 `.opencode.json` / `opencode.jsonc` 不要动。

## 文件地图

### 入口和页面外壳

| 文件 | 作用 |
| --- | --- |
| `src/main.ts` | 挂载 Vue 应用 |
| `src/App.vue` | 应用外壳：按 `screen` 在首页/设置页/游戏页之间切换，绑定 `useJigsawGame` 的状态与事件，管理全局浮层；也负责全局 `paste` 监听读取剪贴板截图 |
| `src/components/HomeView.vue` | 首页：上传区、拖放、预设卡片、最近存档继续入口 |
| `src/components/SetupView.vue` | 设置页：图片预览与淡网格、难度、目标片数、实际行列、恢复推荐 |
| `src/components/PlayView.vue` | 游戏页：顶栏工具、`.workspace-split` 双栏标签与分隔条、独立画布宿主、小地图、缩放工具、框选覆盖层入口 |
| `src/components/AppToast.vue` / `ConfirmOverlay.vue` / `LoadingOverlay.vue` / `OriginalOverlay.vue` / `ResultOverlay.vue` / `SavedSessionsOverlay.vue` / `FrameNameOverlay.vue` | 各类提示与浮层 |
| `src/components/FrameDrawOverlay.vue` | 新分组的框选层；只接受当前激活栏内的拖动，用激活栏 `viewport + screen` 把屏幕框转成世界坐标 |
| `src/components/PuzzleMinimap.vue` | 全局小地图；显示两栏各自的视口矩形，点击/拖动发出世界坐标导航 |
| `src/components/IconSprite.vue` | 内联 SVG 图标定义 |

### 状态与流程（Vue composables）

| 文件 | 作用 |
| --- | --- |
| `src/composables/useJigsawGame.ts` | 总控：`screen`、当前 `active` 运行时、引擎创建/恢复、存档、计时、提示、缩放、自动整理开关、分组操作、`paneViewports` 状态。改跨页流程通常从这里开始 |
| `src/composables/usePuzzleImage.ts` | 图片状态：`chooseFile`、`choosePreset`、`enterSetup`、loading/error、推荐片数；`loadCustomFile` 校验后进入设置页 |
| `src/composables/useSavedSession.ts` | 多局存档的读写、恢复、排序、最多 8 局和失败处理 |
| `src/composables/useGameTimer.ts` | 计时开始/暂停/恢复/累计 |
| `src/composables/useFeedback.ts` | Toast 与确认对话框状态 |

### 拼图核心（纯模型 / 算法）

| 文件 | 作用 |
| --- | --- |
| `src/jigsaw/types.ts` | 全项目数据类型：`Rect`、`Difficulty`（easy/normal/hard）、`Rotation`（0/90/180/270）、`PaneId`/`PaneView`/`PaneViewports`、`PuzzleGroup`、`PuzzleFrame`、`MinimapGeometry` 等 |
| `src/jigsaw/rotation.ts` | 旋转几何：绕格心 90° 旋转、旋转后的边方向、格子/视觉包围盒、Konva Path 的 `x/y/rotation` 变换换算 |
| `src/jigsaw/grid.ts` | 根据图片比例和目标片数选实际行列、推荐片数；`getMaxPieces` 按工作图分辨率/60px 最短格边长算动态上限，硬上限 1500 |
| `src/jigsaw/outline.ts` | 拼块轮廓和世界路径几何（`createBoardGeometry`、`board.pieces` 的 bbox/pathData） |
| `src/jigsaw/engine.ts` | 纯规则引擎：组移动/置顶、旋转组 `rotateGroup`、按朝向的吸附 `planSnap`、落定合并 `applyDrop`、双击拆片 `detachPiece`、命名分组框、进度与完成（要求 rotation 0°）、移出重叠/最近空位、序列化 |
| `src/jigsaw/scatter.ts` | 初始摆放（左画框右拼块网格，seed 确定；普通/困难随机 0/90/180/270° 朝向，槽位按格心最大半径留成正方形）和两栏世界边界 `getWorkspacePaneBoundaryX` |
| `src/jigsaw/packing.ts` | 方形化装箱算法；分组框去重叠/旧移出重叠逻辑使用 |
| `src/jigsaw/camera.ts` | `PaneCamera`：按栏视口做 fit、平移、缩放和世界/屏幕换算，并做固定边距夹紧 |
| `src/jigsaw/scene.ts` | Konva 场景适配层（约 1400 行）：双栏视口、裁剪、相机、拼图节点和分组框渲染、指针/拖拽生命周期、补间动画、位图缓存 |
| `src/jigsaw/sceneAppearance.ts` | 拼图组默认/选中/提示描边与阴影样式 |
| `src/jigsaw/image.ts` | 图片解码、EXIF/透明/GIF 处理、尺寸限制与本地压缩编码 |
| `src/jigsaw/session.ts` | 存档结构校验、摘要、会话 id |
| `src/jigsaw/storage.ts` | IndexedDB `open-game-tools-jigsaw / session` 读写 |
| `src/jigsaw/minimap.ts` | 由引擎数据生成小地图几何（世界范围、画框、拼块、分组框） |
| `src/jigsaw/clipboard.ts` | 从 `ClipboardEvent.clipboardData` 提取图片 `File`，固定命名为“剪贴板截图” |
| `src/jigsaw/presets.ts` / `format.ts` / `random.ts` | 内置预设、格式化/错误文案、seed 随机数 |

### 样式与资源

| 文件 | 作用 |
| --- | --- |
| `src/style.css` | 汇总引入各 CSS |
| `src/styles/base.css` | 全局 reset 与主题变量 |
| `src/styles/home.css` / `setup.css` / `play.css` / `overlays.css` / `responsive.css` | 各页面、浮层和响应式样式；双栏覆盖层、分隔条、激活栏标签在 `play.css` 末尾 |
| `src/assets/presets/*.webp` | 两张预设图（`README.md` 说明来源/用途） |

## 数据流

```text
用户操作（Vue / Konva）
  -> useJigsawGame 编排（screen / timer / save / toast / paneViewports）
  -> JigsawEngine 改变纯数据（groups / frames / moves / hints）
  -> PuzzleScene 把引擎状态映射到 Konva 节点和两栏视口
  -> onAction / onViewportChange / onSelect 回调
  -> useJigsawGame 生成快照、存档、小地图几何并更新界面
```

- **单引擎、单世界**：所有拼块/分组框使用同一套世界坐标。
- **两栏只影响显示和交互**：左栏“拼图板”显示画框 + 左栏拼图，右栏“待拼区”显示右栏拼图。每个组只在一个栏的相机下渲染一次，不复制节点。
- **保存格式不含栏字段**：世界坐标决定归属，刷新/继续时按当前边界重新归栏。每片另有 `rotation`（v5 起存档），记录绕该片原始格心的 90° 倍数朝向。

## 必须知道的实现不变量

### 1. 双栏和世界边界

- `getWorkspacePaneBoundaryX(board)` 给出世界 X 界线。左栏拼图的完整视觉包围盒必须 `right <= boundary`，右栏拼图 `left >= boundary`；组按包围盒中心归栏。
- `handleGroupDrop` 负责目标栏判断和落点夹紧；`resolveAllOverlapsToNearestFree` / `resolveMovedGroupsToNearestFree` / `relocateGroupToNearestFree` 的可选 `paneBoundaryX` 参数保证最近空位不跨栏。**新增任何程序化移动都要传这个边界**。
- 自动整理：开启时清理两栏已有重叠；之后每次拖动只检查刚移动的组；分组标题栏拖动检查被带动的成员。整理时相机不动。
- 跨栏拖动：`beginGroupDrag` 把节点临时移到顶层无裁剪的 `dragLayer` / `dragCamera`，相机不动；`handleGroupDrop` 用目标栏相机换算世界坐标并走引擎落定；拖出游戏区域取消。松手在分隔条上按整组中心/多数归栏，正好压线按最后横向拖动方向，否则回来源栏，然后最小水平位移把整组完全推进栏内。
- 两栏的相机边界只由**本栏内容包围盒 + 固定 16px 屏幕边距**决定（`PaneCamera.clamp`）。内容装得下时仍可在 16px 边距内自由平移（固定边距小于 fit padding，因此初始 fit 有移动余量）；内容装不下时视口可在内容边缘 +16px 内滚动。相机不再夹分栏世界线，分栏只由落点/归属逻辑保证。
- **不要把 `.puzzle-canvas-host` 当作包含分栏 DOM 的容器**：`PlayView` 中 `.workspace-split` 是覆盖层（含 `[data-puzzle-pane]` 与分隔条），`.puzzle-canvas-host` 是独立的空 Stage 宿主。Konva `Stage` 初始化会清空 container 的子节点；两者必须保持兄弟关系。`PuzzleScene` 从 `canvasHost.parentElement` 查询 `[data-puzzle-pane]` 来测量两栏矩形。
- 分隔条宽度变化/窗口缩放由 `ResizeObserver` 触发 `resizeStage`：更新裁剪矩形并用 `camera.centerOn(oldCenter)` 保持两栏各自中心和缩放；`fitAll` 只在开局/重新打散时调用，顶栏适应只调用 `fitActivePane`。

### 2. 相机与坐标

- Konva `Stage` 本身**不再**平移或缩放。每栏一个带裁剪的 `clipPiece` / `clipFrame` 根组，内部 `pieceCamera` / `frameCamera` 具有相同变换，均受 `PaneCamera` 控制。
- `PaneCamera.toWorld(stagePoint)` / `toStage(worldPoint)` 使用当前栏变换；**所有新代码禁止再用 `stage.scaleX()`、`stage.x()` 计算世界坐标或吸附阈值**。
- 缩放：滚轮只缩放鼠标所在栏；顶栏 `zoomBy` 作用于 `activePane`；小地图导航 `centerOnWorld` 按点击世界 X 选择对应栏并设为激活。
- 相机只进行过 fit/pan/zoom/clamp；内容改变时不会自动 fit，避免拖动时画面跳动。

### 3. 旋转、难度与吸附

- **三档难度**：`easy` 无旋转、只吸附原图正确相邻、显示进度；`normal` 带旋转、仍只吸附原图正确相邻且要求当前朝向相同、显示进度；`hard` 带旋转、允许旋转后任意凹凸互补的错误咬合、隐藏进度。`outline.ts` 仍只对 `hard` 使用统一刀模模板；`normal` 用与简单相同的随机轮廓。
- **旋转模型**：`PlacedPiece.rotation: Rotation`，`x/y` 仍是原图坐标系的平移；世界坐标 = 绕该拼块原始格心顺时针旋转 `rotation` 后再加 `x/y`。所有中心判定（分组框成员、小地图位置）用格心；视觉包围盒/占用格/吸附用旋转后的世界 AABB。`rotation.ts` 的 `placedShapeTransform` 把该定义换算成 Konva 绕节点原点的 `x/y/rotation`；`placedVisualBounds`/`placedCellRect` 是其余几何的唯一来源，不要在本文件外自己用未旋转的 `bbox` 计算。
- **初始朝向**：`engine.create` 在 `difficulty !== 'easy'` 时给 `createScatteredGroups` 传 `rotate = true`，普通/困难按同一个 seed 的 rng 在洗牌之后赋随机 `0/90/180/270`；简单全为 0。槽位按格心到凸耳包围盒的最远距离留成正方形并对齐格心，保证任意朝向不会初始重叠。初始化只改外接槽位算法，seed 仍确定。
- **旋转操作**：`rotateGroup(groupId, 1|-1)` 绕当前视觉包围盒中心旋转整组 90°，组内每块增加到相同角度、中心绕 pivot 转；旋转后 `fitFramesToMembers()`。场景右键（顺时针）/Shift+右键（逆时针）对点中的组调用 `selectAndRaiseGroup` 再 `scene.rotateGroup`；顶栏“旋转”按钮和 `R`/`Shift+R` 用当前 `selectedGroupId`。简单模式 `rotationEnabled=false`，按钮禁用且右键不起作用。每次成功旋转在场景里 `registerMove` + `onAction('drag-start')`/`onAction('rotate')`，所以计 1 步并启动计时；场景 `contextmenu` 阻止默认菜单。
- **吸附**：`planEasySnap` 用于 easy/normal，仅检查原图相邻且 `normalizeRotation(a.rotation) === normalizeRotation(b.rotation)`；目标位置按 `neighborCenter - rotateVector(gcB-gcA, rotation) - gcA` 算。`planHardSnap` 用于 hard：遍历四向世界边，用 `orientedEdges(piece, rotation)` 比较旋转后的凸/凹，目标中心按两片旋转后格子尺寸（90/270 交换 cellW/cellH）对齐；`canPlace` 用 `placedCellRect` 检查旋转后格子不重叠、相邻边不冲突。`groupsOverlapByCells`、`getGroupBounds`、`getBounds`、`minimap.ts` 都已改旋转后几何。
- **完成**：`isArrangementCorrect` 要求全部 rotation 为 0 且 x/y 等于首片；普通/困难拼成整图但整体 90/180/270° 不算完成，`rotateGroup` 转正后触发结算。进度仍按组数，旋转不改变组数。
- **存档 v5**：`SavedPiecePlacement.rotation` 必写；`SavedSession.version = 5`、`difficulty` 可为 easy/normal/hard。`storage.ts` 的 `normalizeSession` 接受 v5 严格校验 rotation，v4 保留 frames、补 rotation0，v3/v2/v1 迁移到 v5 并补正向；旧 v4 难度仅 easy/hard。继续旧存档时 `engine.restore` 也把缺失 rotation 归一为 0（easy 强制 0）。若改字段，继续升版本并更新 `upgrade...`。

### 3.5 画框吸附（边/角块）

- 位置：`engine.planFrameSnap`（纯几何）；`scene.handleGroupDrop` 在 `planSnap` 返回 null、`targetPane === 'left'` 时调用；`animateFrameSnapDrop` 做 0.14s 补间，完成后 `engine.applyDrop(..., null)` + `settleAfterDrop`，不合并组；仍计原有 1 步并 `afterMove(...,'snap')`。
- 几何：按 `normalizeRotation(placed.rotation)` 后的 `orientedEdges` 找 flat 边；`placedCellRect` 给出旋转后的格子矩形，现有 `snapToleranceWorld('left')` 作为阈值。边块只有一条 flat 边：对应 top/bottom/left/right 只修一个轴，沿边中心需在画框范围内；角块同时有横、竖直边：枚举横竖直边组合得到四个框角目标，欧氏距离 ≤ 容差才返回 `kind:'corner'`，不做单边吸附；一行/一列等相对直边仍按边块逐条处理。只返回整组所需 `correctionX/Y`，不改 piece rotation，不合并、不检查占用（与无吸附落点一样允许玩家自由叠放）。
- 优先级：块间吸附（`planSnap`）> 画框吸附；两者都无则原无吸附落点。画框吸附只对左栏落点（`targetPane==='left'`）生效，右栏不吸；自动整理开启时 `afterMove` 仍会按普通重叠规则处理贴框后的组。完成检测不变：必须全组 rotation 0 且 x/y 相同，所以歪着贴框不会完成。
- 测试入口：纯模型可构造 `JigsawEngine`，修改单块 `rotation/x/y` 后调用 `planFrameSnap`；已覆盖正置边块、旋转 90° 错误角度边块、角块双直边、角块只靠近单边不吸、整组（任一成员为边块）等用例（临时自测已删）。

### 4. 拖动生命周期和动画

- `createGroupView` 给每组节点绑定 mousedown/dragstart/dragmove/dragend/dblclick。
- `beginGroupDrag` 记录来源栏、起始世界指针（来源栏相机换算）、最后横向移动方向；节点移到 `dragCamera`。`recordGroupDrag` 更新方向。
- `handleGroupDrop` 确定目标栏、换算目标世界坐标和抓取偏移、夹紧包围盒、把节点移回目标栏 `pieceCamera`，然后 `registerMove()` → `planSnap` → `applyDrop` / `animateSnapDrop` → `settle...` → `afterMove`。
- `afterMove` 仅在自动整理开启时做局部最近空位检查（带边界），补间结束才回调 `onAction`；`finishSpread` 的按钮去重叠也播放补间，并在完成后 `fitActivePane`。
- `busy` 期间禁止新拖动/整理；`activeTweens` 清理。`animateGroupChanges` 用“视图偏移旧位置−新位置 → 0”的补间方式。
- 不要假设节点永远在 `this.layer` 直接子级；结构是 `layer > 左/右 clipPiece > pieceCamera > group node`，拖动时短暂在 `dragLayer > dragCamera`。

### 5. 分组框

- `createFrameView` 按框中心归栏：背景加入对应 `pane.frameBackdrop`，标题加入对应 `pane.frameCamera`。`updateFrameChromeScale` 用**该栏相机缩放**做 inverse，标题屏幕大小固定。
- 标题拖动 `handleFrameDragMove/End` 会按当前栏边界和成员包围盒夹紧 dx，不能把框带进另一栏。`syncFrames` 在框创建/改名/删除/整理重建时销毁重建全部标题与背景。
- 分组框按钮“去重叠”回调 `onFrameSpreadRequest` → `useJigsawGame.handleFrameSpread` → `scene.spreadFrameOverlaps`（当前使用引擎原有按框方形化/边侧放置逻辑；它仍不知道两栏，若未来出现跨栏边缘问题，需要像最近空位一样加边界约束）。
- 框选只在激活栏生效：`FrameDrawOverlay` 的 `screen` 是激活栏屏幕矩形，坐标 = `viewport.x + (localX - screen.x) / screen.width * viewport.width`。

### 6. 节点缓存和性能

- 当前所有可玩片数（`engine.total >= 6`）都启用拼块位图缓存。`refreshGroupStyle` 在应用样式后对子 `Konva.Path` 调 `cache({ pixelRatio })`；任何改拼块外观的操作都必须经过它，否则样式不会刷新或会使用旧缓存。
- 双击拆片销毁旧 Path 释放缓存；合并时子节点 moveTo 保留缓存。
- 平移/缩放渲染性能依赖缓存，但引擎的 `relocateGroupToNearestFree` 是 32 方向环形搜索、每候选扫障碍；300 片已验证，动态上限允许到 1000 片（分辨率足够时）。1000 片级目前只做了纯轮廓生成（约 87ms）与类型检查，完整浏览器交互性能仍需实测；若卡顿，优先加空间索引/降低 `MAX_PIECES`，不要只保留 UI 上限。

### 7. 存档、图片和剪贴板

- `SavedSession` 当前是 v5（含每片 `rotation` 与三档 `difficulty`）；正文下方“存档、图片和剪贴板”也记录了 v4 及更早迁移。增加持久字段要升版本、在 `storage/session/useJigsawGame` 迁移旧版本并更新规格。
- 图片整个流程本地完成：`loadCustomFile` / `loadPreset` / `loadSavedCustomImage` 受 30MB、60MP、最长边 3840（保留 4K）等限制。
- Ctrl+V 在 `App.vue` 的 `handlePaste` 中处理：仅首页/设置页、非加载中、非输入/可编辑焦点、无 dialog 时读取；`clipboardImageFile` 取 `items` 的 image 文件，回退 `files`，命名为“剪贴板截图”，走同一个 `chooseFile`。
- 自动整理开关 `autoResolveOverlaps` 只存在页面内存，不写存档；新场景创建时如果为 true 会调用 `enableAutoResolveOverlaps`。

## 常见改动从哪里下手

| 想改什么 | 主入口 | 还要看/注意 |
| --- | --- | --- |
| 新难度/吸附规则 | `engine.ts`（`planSnap`/`planEasySnap`/`planHardSnap`/`applyDrop`）、`types.ts`、规格 | `useJigsawGame.createRuntime` 传 difficulty；SetupView/PlayView 文案；旧存档兼容 |
| 修改旋转/吸附几何 | `rotation.ts`、`engine.ts`（`rotateGroup`/`planEasySnap`/`planHardSnap`/`canPlace`）、`scene.ts`（`applyPlacementsToShapes`/`rotateGroup`/contextmenu） | 任何用 bbox/cell 的新代码都要走 `rotation.ts` 的旋转后几何；不要假设 rotation 恒 0 |
| 新移动/重叠整理规则 | `engine.ts` 的 `findOverlapMoveGroupIds`、`resolve...NearestFree`、`relocateGroupToNearestFree`、`spread...` | 必须保留 `paneBoundaryX`；场景 `afterMove` 通知；动画/存档回调 |
| 新拖动交互/鼠标手势 | `scene.ts` 的 `handleGroupDrop`、`beginGroupDrag`、`handleFrameDrag*`、wheel/mousedown/beginPan | 两栏相机换算、dragLayer、busy、`syncAllGroupPanes` |
| 新页面/工具按钮 | `PlayView.vue`、`App.vue`、`useJigsawGame.ts`、`styles/play.css` | 用 `pending`/`complete`/`busy` 守卫；场景回调新增字段要同步 composable 类型 |
| 新小地图/导航 | `jigsaw/minimap.ts`、`PuzzleMinimap.vue`、`useJigsawGame.handleMinimapNavigate`、`scene.centerOnWorld` | 两栏 `PaneViewports` 的 `viewport/screen` 结构 |
| 新持久化字段 | `storage.ts`/`session.ts`、`useJigsawGame.buildSavedSession`/`launchRuntime` | 升版本 + 迁移 + 规格验收；不要只改内存类型 |
| 新图片入口/格式 | `image.ts`、`usePuzzleImage.ts`、`App.vue` paste / HomeView 上传 | 复用 `loadCustomFile`，沿用大小/像素限制和错误文案 |

## 新增功能的工作流

1. 先改 [设计规格](../../docs/superpowers/specs/2026-12-22-jigsaw-design.md) 对应规则，再改 [实现计划](../../docs/superpowers/plans/2026-12-22-jigsaw.md)（这个仓库把 spec/plan 与代码一起提交）。
2. 纯规则放 `engine.ts`/`jigsaw/*.ts`；渲染/指针放 `scene.ts`；状态编排放 `useJigsawGame.ts`；页面展示放 `components/*.vue`。不要在 Vue 里复制引擎规则。
3. 保持两条不变量：**双栏落点/自动移动必须受世界边界限制**、**平移只按 `PaneCamera` 的内容+16px 边距规则夹紧**。
4. 改动后至少跑 `vue-tsc`、`pnpm run build:拼图`，并更新 `result/拼图/index.html`。本文档如有新文件/新不变量，同步补上。

## 手工验收基线（改动相关时逐项走）

- 6 / 32 / 300 片能开局；左栏画框、右栏待拼区完整显示；两栏可独立缩放/平移；内容小于可视区时可在 16px 边距内左右/上下移动并停住；放大后可滚动，缩小仍可边距内移动。
- 难度与旋转：设置页四档可选（简单/普通/困难/地狱）；普通/困难/地狱开局随机朝向；地狱还随机镜像部分拼块；简单不能旋转；右键单击顺转（Shift 右键逆转）、中键单击逆转、双击右键/中键翻转（仅地狱）、←/A 逆转、→/D 顺转、↑/W/↓/S 翻转（仅地狱），R 不再是快捷键；左键选中明显外发光；普通仅正确相邻且同朝向吸附，困难/地狱旋转后凹凸相合可错误吸附；旋转/翻转计步，整体拼好但未转正或仍有反面不结算；刷新后 rotation/flipped/moves 恢复；旧 v4 存档能当作简单正常继续。
- 画框吸附：将单独上边块转到 90° 拖到左栏右边框中段，保持 90° 吸到右边框、沿边位置不再变；将左上角块转到 90° 拖到右上角附近，吸到右上角；没转的角块只靠近一条边不应吸；整组内任一边块符合也应带着整组一起吸；简单/普通/困难都能用；贴合后拖动仍可分开；完成仍要求转正。
- 分块上限：边角标记默认关闭；设置页按当前图片工作分辨率显示并限制最高片数（44px 最短边、全局 1000），1920×1080 最高 1000、960×541 最高 252、100×100 最少 6；改变图片/裁剪后上限和推荐刷新。
- 右栏拼图拖过中线：预览跨栏可见；落左栏可吸附/合并，落右栏回空位；落在分隔线时整组自动进正确栏且不压线；走错区域松手取消。拖完两栏相机不动。
- 顶栏“移出重叠”只整理当前激活栏；自动整理开启后已有重叠分别清理，之后拖动只检查本次移动组；分组框/框选/标题栏拖动不跨栏；小地图两栏视口高亮。
- 点选/拆分/合并/提示/计时/步数/保存/继续/重新打散/复制粘贴截图不回归；1024px 宽度分栏可用，分隔条拖动/双击复位正常。
- 只把源码、spec/plan、文档和由 `pnpm run build:拼图` 生成的 `result/拼图/index.html` 一起提交；不要动用户自己的 `.opencode.json` / `opencode.jsonc`。

### 2026-12-23 增量：参考图、边角标记、盲拼、裁剪与完成卡片

- 场景：`referenceImage` 是左栏 `pieceCamera` 中画框上的半透明 `Konva.Image`，`setReferenceOpacity` 直接控制 opacity/visible（0 隐藏，默认 0.38）；`composable` 用 `referenceOpacity`(0–100, 默认 38) 在场景启动后按 `blindMode ? 0 : value/100` 设置。`pieceMarkers` 为每个边/角块加的 `Konva.Circle`（`edgeMarkKind`：同时有横/竖直边为角块橙色，否则边块金色），设置 `edgeMarker` 属性让 `sceneAppearance.applyGroupStyle` 和位图缓存循环跳过；`applyPlacementsToShapes` 按格心更新标记位置；`setEdgeMarksVisible` 切换可见；拆片时销毁旧标记，重建新组时重建。
- 盲拼：`blindMode` 是设置页独立 `defineModel`，`LaunchOptions/ActiveRuntime` 携带并在新建、继续、重新打散、再拼一次中保留；`useJigsawGame` 的状态为 `referenceOpacity`（0–100，默认 38）、`edgeMarksVisible`（默认 false）、`blindMode`（默认 false）；PlayView 在盲拼时禁用参考图/原图并显示盲拼标题；`SavedSession.blindMode` 写入 v5，`normalizeSession` 对同版本缺失字段补 false。
- 裁剪：`image.cropLoadedImage(image, rect)` 在工作画布上裁剪、重新编码 Blob 并返回 `kind:'custom'`；`usePuzzleImage.cropImage` 复用加载态/错误与 `enterSetup` 重算推荐；SetupView 的裁剪入口打开 `ImageCropOverlay`，emit `crop-image` → App → `cropImage`。裁剪结果可正常存档/继续。
- 完成卡片：`jigsaw/completionCard.ts` 的 `createCompletionCardBlob`/`saveCompletionCard` 用 Canvas 生成 1200×1460 PNG 并下载；ResultOverlay 接收 `difficulty`/`blindMode`，按钮保存并显示局部错误。
- 样式：窄屏 `@media (max-width:1200px)` 隐藏 `.play-tools .tool-button > span`，新增参考图/边角标记按钮、裁剪浮层、盲拼开关、完成卡片错误样式。新工具按钮都依赖 title/aria-label。
- 验证：普通 6 片 + 裁剪后自定义图片：参考底图默认显示（截图确认），金/橙边角圆点可见，参考图/边角标记按钮切换状态正确；盲拼普通开局标题“普通模式 · 盲拼”、画框空白、参考图/原图按钮禁用，存档摘要显示盲拼；裁剪拖动约 50% 区域后得到 960×541 新图/Blob，推荐片数刷新；注入已完成的盲拼存档进入结算后点击“保存完成卡片”，生成并下载 1,998,848 字节的 1200×1460 PNG，成功卡片标题含“普通模式 · 盲拼模式 · 6 片”；1024px 下工具标签隐藏且工具栏右缘 1008px 未溢出。

后续方案：[不规则拼块（暂未实现）](../../docs/superpowers/specs/2026-12-23-jigsaw-irregular-pieces-proposal.md)

### 2026-12-23 增量：动态分块上限、中键旋转、选中外发光

- `grid.ts`：`MAX_PIECES=1000`、`MIN_PIECE_EDGE_PX=44`、新增 `getMaxPieces(width,height)`；`chooseGrid` 的 target/网格枚举以动态 max 为界；`recommendTarget` clamp 到动态 max。`usePuzzleImage` 的推荐改用 `image.width/height`（工作图分辨率）；SetupView computed `maxPieces` 驱动 range/number max、`clampTarget`、滑块末尾与说明文字。市场参考：onlinejigsawpuzzles.net 24–1000；Magic Jigsaw Puzzles 最高 1000；Puzzles & Jigsaws Pro 与 Foony Jigsaw Puzzle Online 最高 2000；Wikipedia 实体成人拼图常见 1000–2000、更高 3000–5000。本应用阈值取主流休闲线上的 1000。
- `scene.ts`：`handleMiddleRotate` 在分组 mousedown(button=1) 延迟 280ms 单击顺时针；300ms 内同组第二次按下取消 timer 并逆时针；`performMiddleRotate` selectAndRaise + rotateGroup；`pendingMiddleRotate` 在 destroy 清理；`dblclick` 只接受 button=0 避免双击中键触发双击拆片；普通左键 mousedown 才选择。`sceneAppearance` 选中的 shadow 改暖金 `rgba(255,172,68,.98)`、blur28/no offset、stroke2.5。
- 默认值：`useJigsawGame.edgeMarksVisible=false` 与 scene 字段 false，UI 初始不再显示标记。
- 验证：`getMaxPieces`/chooseGrid/recommendTarget 纯自测（1920×1080→1000、1280×720→464、960×541→252、100×100→6，实际 grid ≤ max）；41×24=984 片轮廓生成 87ms；`vue-tsc` 通过。中键手势、选中发光、动态 UI 的浏览器自动化因为本机 agent-browser 会话挂起未完成；人工验收优先确认中键单击/双击不触发拖动或双击拆片、明显外发光和片数滑块 max。

### 2026-12-23 调整：参考图改为透明度滑块

- `useJigsawGame.referenceOpacity`（0–100，默认 38）取代 `referenceVisible`；`handleSetReferenceOpacity(value)` 夹取/取整并调用 `scene.setReferenceOpacity(value/100)`；场景启动/继续/重开用 `blindMode ? 0 : referenceOpacity/100`，盲拼时滑块禁用并显示“盲拼”。
- `scene.setReferenceOpacity(opacity)` 设置 `referenceImage.opacity(clamp01)` 与 `visible(opacity>0)`；0% 即隐藏。默认 38%。
- PlayView 顶栏“参考图”按钮移除；左栏“拼图板”标签右侧新增 `.reference-control`（图标 + 参考图 + range 0–100 step1 + 输出百分比/关闭），用 `@input` emit `reference-opacity`；左栏 pane 的 aria-hidden 移除外层、仅保留给“拼图板”标签，使 range 可访问。滑块在 workspace overlay 内 `pointer-events:auto`，并阻止 pointerdown/mousedown 冒泡，不影响画布拖动。
- 验证：vue-tsc 通过；浏览器自动化仍因环境挂起未实测（人工验收滑块拖动即时变透明度、0% 隐藏、盲拼禁用、左栏拖动不受影响）。

### 2026-12-23 增量：地狱难度、随机翻转与鼠标/键盘重映射

- 难度 `hell`：继承困难（outline.ts 的 uniform 对 hard/hell；engine.planSnap 对 hard/hell 走 planHardSnap，隐藏进度 `hidesProgress`）；`JigsawEngine.create` 传 `flip = hell` 给 `createScatteredGroups(board,seed,rotate,flip)`，在旋转随机数之后按 seed 赋约 50% `flipped`。
- `types.ts`：`Difficulty` 加 hell、`PlacedPiece.flipped` 必填、`SavedPiecePlacement.flipped?`。`rotation.ts`：`mirrorSide`、`orientedEdges(piece,rotation,flipped)`、`placedVisualBounds` 镜像、`placedShapeTransform` 返回 `scaleX`；scene `createPieceShape` 设 scaleX，`applyPlacementsToShapes` 使用完整 transform。
- `engine.ts`：`flipEnabled`、`flipGroup`（pivot=视觉包围盒中心，x 镜像、y 不变，rotation 取负、flipped 取反）；`isArrangementCorrect` 要求 `flipped !== true`；restore/serialize 携带 flipped；`planHardSnap`/`canPlace`/`planFrameSnap` 传给 `orientedEdges`。`scene.flipGroup` 计 1 步、启动计时、`onAction('flip')`；`SceneAction` 加 `flip`。
- 鼠标：`pendingMouseAction`（取代 pendingMiddleRotate）统一处理右键/中键；mousedown button1/2 进入 `handleMouseAction`；右键单击顺时针（Shift+右键逆时针别名），中键单击逆时针；同键同组 300ms 内再次按下取消单击并 `performMouseFlip`（仅 hell）；单击延迟 280ms；右键 `contextmenu` 只 preventDefault，不再旋转；非 hell 双击不动作。左键 dblclick 仅 button=0 才拆片。
- 键盘：App `handleKeydown` 移除 R；←/A 逆时针、→/D 顺时针，↑/↓/W/S 翻转；忽略输入/浮层/重复/无选中；composable 新增 `canFlipSelected`、`handleFlipSelected`（仅 hell）。PlayView 提示与旋转按钮 title 更新；SetupView 四档（2×2 网格）。
- 存档 v5：difficulty allow hell；`isSavedGroupV5` 校验可选 flipped bool；`normalizeSession` v5 和 `withDefaultRotation` 补 `flipped: piece.flipped === true`。
- 验证：临时纯模型自测通过——hell 初始有翻转且与 hard 同 seed 旋转一致、非 hell flipGroup 拒绝、非翻转/翻转×0/90/180/270 的 shape 坐标与 F+旋转公式一致、flipped 视觉 bbox 镜像、orientedEdges 左右互换、整组翻转 round-trip、完成需 flipped=false、flip 序列化、旋转 90°+镜像的正确相邻在 hardSnap 可吸；`vue-tsc` 通过。浏览器自动化在之前会话中挂起，本次未做浏览器实测；人工重点验收：地狱镜像外观、右键双击/中键双击翻转（不触发单击旋转/拆片）、方向键/WASD、选中发光仍正常。

### 2026-12-23 调整：舒适大小阈值（60px/1500/4K 工作图）

- 用户选择以屏幕舒适为先并接受在另一台电脑上打开：`grid.ts` 的 `MAX_PIECES=1500`、`MIN_PIECE_EDGE_PX=60`；`image.ts` 的 `MAX_WORKING_EDGE=3840` 保留 4K 作为工作图。
- 新值：1920×1080 最高目标 576（32×18，60×60px）；1280×720→252（21×12，61×60px）；2560×1440→1008（42×24，61×60px）；3840×2160→1500（目标 1500 实际 51×29=1479，75×75px）；更大的图按工作图 3840 或全局1500 截断。4K 工作图/1500 片的浏览器性能未实测；纯网格计算已验证。
- `usePuzzleImage.clampTarget(value,image)` 改为 `getMaxPieces(image.width,image.height)`（此前仍硬编码 300，继续较大对局时会把目标片数截回 300）；`adoptImage` 传当前 image；设置页说明全局上限 1500。
- 验证：纯模型网格表（上列值）；vue-tsc/build 待跑。人工验收重点：4K 上传是否保持 3840 工作图、1000/1479 片打开/拖动/自动整理是否可承受、继续大对局后返回设置页目标片数不再变 300。

### 2026-12-24 增量：HUD 移出画布（底部控制栏/小地图折叠）

- `PlayView.vue`：`.play-main` 内分 `.play-stage`（workspace/canvas/FrameDraw）与 `.play-dock`（参考图、pane-legend、小地图开关、zoom-tools、play-tip、可选 PuzzleMinimap）。`minimapOpen = ref(false)`；按钮 `aria-expanded`/`aria-controls`，`PuzzleMinimap` 只在 `minimapOpen && geometry && viewports` 时显示。舞台内不再有 `.workspace-pane-label` 与 reference-control。
- `play.css`：`.play-main` 纵向 flex；新增 `.play-stage`/`.play-dock`/`.play-dock-main`/`.play-dock-controls`/`.pane-legend`/`.dock-minimap-toggle`；`play-tip`、`zoom-tools`、`minimap`、`reference-control` 全部变文档流定位，移除绝对定位；`minimap` 底栏占宽，展开时舞台 flex 自动让高。`IconSprite` 增加 `i-map`。
- 注意：`workspace-pane-label` 样式仍保留在 CSS 但模板不再使用；`canvasHost` 仍是 `.puzzle-canvas-host`，分隔条宽度计算读它的 rect（现在高度只到 dock 上沿）。小地图默认折叠，`minimapGeometry` 仍由 composable 每次更新，打开即用最新状态。
- 验证：vue-tsc/build 通过；浏览器自动化仍不稳定，需人工确认 1440/1024 无遮挡、开合地图时舞台高度变化和拖拽/分隔条正常。

### 2026-12-24 调整：底部 HUD 合并到顶栏

- 删除 `.play-dock` footer；将 `.play-hud`（`.reference-control`、`.pane-legend`、`.hud-minimap-toggle`、`.zoom-tools`、`.play-tip`、可选 `PuzzleMinimap`）插入 `.play-bar` header 末尾，作为第二行。`.play-bar` 现为 `flex-wrap: wrap` + `column-gap`/`row-gap:0`；`.play-hud` flex-basis 100%，由 `.play-stage` 独占剩余高度。
- `minimapOpen` 默认仍为 false；小地图在顶部 HUD 行右侧展开时占 190px，舞台 flex 自动让高；无底部栏、不在舞台覆盖。响应式 `.play-bar` 改用 `column-gap` 防止行距。
- 验证：vue-tsc/build 通过；浏览器自动化未完成，人工确认提示/参考图/栏图例/缩放/小地图均在顶部、开合地图舞台高度变化、分隔条和拖动正常。

### 2026-12-24 最终调整：小地图跨顶栏两行常驻

- `PlayView` header 直接 grid：`.play-bar-main`（第1行）、`.play-hud`（第2行）占列1；`PuzzleMinimap`（无 toggle、无 minimapOpen）占列2并 `grid-row:1 / span 2`，有 `minimapGeometry && paneViewports` 时始终显示。删除 `.hud-minimap-toggle` 与 minimapOpen。`.play-hud` 只剩控制项+提示；`.zoom-tools margin-left:auto` 让缩放靠右。
- `.play-bar` `display:grid; grid-template-columns:minmax(0,1fr) auto; grid-template-rows:auto auto; column-gap:20px; row-gap:0`; 新增 `.play-bar-main` 样式；`.play-bar > .minimap` 跨两行居中靠右。响应式 ≤1210：`.play-bar-main {flex-wrap:wrap; row-gap:6px}`，`.play-bar > .minimap {width:170px}`；≤900 `.minimap` width160。
- 验证：vue-tsc/build 通过；浏览器自动化仍挂起未截图，人工验证 1440/1024 顶栏小地图跨行、无重叠、提示/参考图/缩放/栏图例在第二行、画布全高。

### 2026-12-24 增量：左侧上下分区与多分组托盘

- 类型：`PaneId=string`；`PaneViewports={panes:Record<PaneId,PaneView>,active:PaneId}`；`PuzzleGroup.trayId?`、`SavedGroup.trayId?`、`SavedSession.trays`（storage v5 可选、默认 `['tray-1']`）。`useJigsawGame` 增加 `trayIds`、`handleAddGroupTray`、`handleRemoveGroupTray`、`syncTrayLayout`（nextTick→scene.refreshPaneLayout→persistNow）；新局重置、继续恢复、删除托盘清 trayId 退回 right。
- 场景：移除 `PANE_IDS`；`panes/paneRects/paneElements` 动态；`measurePaneRects` 从 DOM `[data-puzzle-pane]` 取真实 rect；`buildPane` 抽出；构造时 `paneIds` 发现、非 left/right 空托盘复制右侧相机；`refreshPaneLayout` 处理增删、重绑 ResizeObserver、sync；`getPaneForGroup` 优先 group.trayId；`fitAll/emitViewportChange/syncGroupPane/paneAtStagePoint/centerOnWorld/resizeStage` 动态；新增 `nearestPaneAtStagePoint`；小地图遍历 `panes`。
- 拖放：托盘不 planSnap/frameSnap；`group.trayId=targetPane`（托盘）或 `undefined`（left/right）；`planSnap` 增加 allowedAnchorGroupIds，scene 只允许同窗格锚点；下方托盘只暂存不吸附。`engine.memberGroupIdsInRect/frameContainsGroup` 跳过 trayId（命名分组框只在 left/right 管理）。
- PlayView：`.workspace-left`（board pane + `.workspace-left-divider` + `.group-area`）；`group-area-head` + `group-tray-grid`；`trayRows` 列数 ceil(sqrt(n))≤3、最后行 flex 拉满；`trayRowWeights/trayColWeights`、`leftBoardWeight/leftGroupWeight` 本地 ref，窗口 pointermove 拖分隔条；每个托盘 `.group-tray-head` 编号/删除按钮 + `.group-tray-view.workspace-pane[data-puzzle-pane]`；`activeView` 改读 `paneViewports.panes[activePane]`；托盘激活时“新建分组”禁用。CSS 新增 workspace-left/divider/group-area/add/tray/grid/splitter/tray-view active 样式。
- 限制：托盘最多9个；重命名/排序未做；分隔条与权重不持久化（托盘数量/归属持久化）；托盘与 right 共享世界坐标但通过 trayId 专属显示，计划/框选等注意只用窗格归属；小地图显示所有窗格视口。
- 验证：vue-tsc/build 通过；纯模型 trayId restore/serialize/detach 通过；浏览器自动化仍挂起，未 UI 实测，需按验收项人工检查（+增删、grid 1/2/3、拖分隔、独立相机缩放/平移、拖入/拖回、无吸附、刷新恢复、命名分组框 disabled 于托盘）。

### 2026-12-24 调整：分组托盘允许拼接，完成限定在完成区

- `scene.handleGroupDrop`：移除 targetIsTray 的无吸附分支；所有目标窗格调用 `planSnap`，allowedAnchors 仍按同窗格过滤；`planFrameSnap` 仅 target left。托盘内按难度规则吸附/合并，组 trayId 保持目标托盘。
- 完成：新增 `scene.isCompletionInBoard()`（engine.snapshot.complete 且 getPaneForGroup(group)==='left'）；`handleSceneAction`/`launchRuntime` 用它 gate `finishGame`；托盘里拼完整只保存不结算。
- 验证：vue-tsc/build 通过；浏览器自动化未完成，需人工验收托盘吸附合并、组跨窗格拖放、完成区结算门控。

### 2026-12-24 调整：待拼区与分组区域对调

- `.workspace-left` 顺序：left pane → workspace-left-divider → right pane（inline flexGrow=leftGroupWeight）；`workspace-divider` 后 `.group-area` 改为 grid column3 的整列分组区域。上下分隔调完成区/待拼区高度；左右分隔调左列/右侧分组区域宽度。场景不受影响（窗格由 data-puzzle-pane 动态识别）。
- CSS：workspace-left 的两个 pane 都 flex:1 min-height:120；workspace-split > .group-area grid-column3；group-area 删除 flex:1/inline flexGrow 依赖。
- 验证：vue-tsc/build 通过；浏览器自动化未完成，需人工确认新位置和拖拽/吸附/结算仍正常。

### 2026-12-24 调整：左下待拼区初始拼图更宽扁

- `scatter.ts`: `TARGET_LAYOUT_ASPECT` 移除，`TARGET_TRAY_ASPECT=2.3`；`rightSideSlots` 的行数候选由整体桌面 fit 改为散落块自身宽高比与 2.3 的对数误差最小。槽位/间距/坐标起点/boundary/seed 不变。新局初始网格更宽扁、左下 fit 后拼块更大；旧存档不重新散落。
- 验证：纯模型抽样 6/16/32/48/96/300/1000 片宽高比约 1.52/1.71/2.00/1.81/2.68/2.09/2.29；vue-tsc/build 通过；浏览器自动化未完成，需人工看一下左下初始大小。

### 2026-12-24 调整：移除无用按钮，自动整理默认开启

- PlayView 移除“移出重叠”“新建分组”按钮及 FrameDrawOverlay/框选状态/events；App/composable 移除 handleSpreadOverlaps、handleCreateFrame 导出/绑定。引擎与 Scene 的旧分组框渲染及标题交互保留（无新建入口）；FrameDrawOverlay.vue 文件保留。
- `autoResolveOverlaps = ref(true)`；新场景启动自动调用 enableAutoResolveOverlaps，按钮可手动关闭。（后续已按用户要求改回默认关闭，见文末“左上画面锁定 + 自动整理默认关闭”。）
- 验证：vue-tsc/build 通过；浏览器自动化未完成，需人工确认按钮布局与自动整理初始状态。

### 2026-12-24 修复：自动整理只处理同窗格

- `engine.resolveMovedGroupsToNearestFree` / `resolveAllOverlapsToNearestFree` / `relocateGroupToNearestFree` 增加可选 allowedGroupIds：碰撞与障碍只检查同窗格；tray 组忽略 frames。`scene.afterMove` 用移动组所在窗格的组集；`enableAutoResolveOverlaps` 按 paneId 分别整理。修复多窗格共享世界坐标时隐藏组把移动拼图挤走。
- 验证：vue-tsc/build 通过；用户实测“开关自动整理后正常”佐证根因，需再确认默认开启不复发。

### 2026-12-24 调整：去掉分组区蒙版、待拼区可互换、“整理”按钮

- **不要给覆盖画布的布局层加底色**：`.group-area` 之前的 `rgba(255,250,241,.35)` 背景和 `.workspace-pane.is-active` 的 `.035` 高亮会盖在 Konva 画布上，导致拖进右侧分组区域的拼图发灰/褪色。现在两者都透明，激活态只用 inset box-shadow 描边。
- 互换：`useJigsawGame.scatterSide`（`'bottom'|'right'`，持久化到 `SavedSession.scatterSide?`，缺省 bottom）控制布局。`PlayView` 的 `.workspace-split` 直接用 grid 摆放 left / 上下分隔 / right / 左右分隔 / group-area（不再有 `.workspace-left` 包裹）；`.is-scatter-right` 时 right 占列3跨3行、group-area 落列1行3。窗格身份不变：`right` 始终是待拼区（世界边界右侧，无 trayId），托盘照旧用 `trayId`；互换只是屏幕位置。`scene.relayoutPanes()` 重新测量并 fitAll；`handleSwapScatterSide` 切换后会自动 `arrangeScatter`。
- 散落方向：`ScatterOrientation='horizontal'|'vertical'`。`scatter.layoutSlots` 横排仍按 `TARGET_TRAY_ASPECT=2.3` 按行填充；竖排是同一网格转置（按列填充）。`JigsawEngine.create(board,seed,difficulty,scatterOrientation)` 按方向新建散落；继续旧存档不改位置。改动布局后要重新 fit 窗格：`scene.relayoutPanes()`（别直接改 CSS 后只等 ResizeObserver，它只保中心不重新 fit）。
- “整理”：`engine.rearrangeScatterGroups(orientation)` 只动待拼区（无 trayId 且中心在 boundary 右侧）的组：按中心排序，用 `getScatterArrangeSlots` 的槽位（≥初始槽位，有合并组按最大包围盒放大）把整组移过去，保留组内布局/rotation/flipped，不改步数、不动完成区和托盘。`scene.arrangeScatter` 负责 fit 待拼区相机、0.24s 补间与 `onAction('arrange')`；`handleArrangeScatter` 处理 toast 和 busy。场景新增 `isBusy` getter 供按钮守卫。
- 入口：HUD 控制行 `.layout-tools` 两个 `.layout-tool` 按钮（“整理”“互换位置”）；图标 `i-arrange`/`i-swap`。1024/1440 下已在 headless Chrome 验证可见、顶栏不溢出；6 片实测横排 3×2 ↔ 竖排 2×3、刷新继续恢复 right、拖走一片后整理为 3+2 紧凑网格。纯模型自测 6/16/32/48 片横竖块比例与无重叠、合并组/托盘/完成区过滤通过（临时脚本已删）。`vue-tsc --noEmit` 通过；按仓库约定未自动跑 build，请手动 `pnpm run build:拼图` 验收并生成 `result/拼图/index.html`。

### 2026-12-24 调整：左上画面锁定 + 自动整理默认关闭

- 画面锁定：`useJigsawGame.viewLocked`（页面内存，默认 false）+ `handleToggleViewLock`；新场景建好后调用 `scene.setLeftViewLocked(viewLocked.value)` 同步。PlayView HUD `.layout-tools` 增加第三个按钮“锁定画面 / 已锁定”（`aria-pressed`、`i-lock`），App 绑定 `:view-locked` 与 `@toggle-view-lock`。
- `PuzzleScene.leftViewLocked` / `setLeftViewLocked`：`beginPan` 在 `paneId==='left' && leftViewLocked` 时直接 return → 左上拼图区域空白左键拖动不再平移画面；`centerOnWorld` 目标为 left 且锁定时 return → 小地图点击也不会移动左上视野；正在进行的平移会在上锁时通过 `panCleanup` 停止。滚轮 `zoomAt`、`zoomBy`、`fitActivePane`、`fitAll`、窗口 resize 的 `centerOn`、互换后的 `relayoutPanes` 都不受锁影响（仍可缩放/适应）；右侧待拼区和各托盘仍可自由拖动平移。
- 锁定的是画面（相机平移），不是拼图：拼图块拖动/旋转/吸附/合并、分组框拖动、拆片等照常；上锁只限制左上窗格的平移。
- 自动整理默认关闭：`autoResolveOverlaps = ref(false)`，刷新页面后初始为关闭；`launchRuntime` 的 `if (autoResolveOverlaps.value) enableAutoResolveOverlaps()` 因此不会自动清理；按钮仍可手动开启，开启后本页面会话内跨对局保留原语义。
- 验证：`vue-tsc --noEmit` 通过；headless Chrome 实测 1440×900 与 1024×768：默认 `.tool-button--auto` 非 active；锁定按钮显示“锁定画面/已锁定”、`aria-pressed` 正确、顶栏不溢出；未锁时左上拖动改变 viewport，上锁后左上拖动 viewport 完全不变，右侧待拼区拖动仍改变；上锁时左上滚轮缩小 viewport 宽度（2068→1880）、缩放按钮继续缩小（→1566）、适应按钮正常回到 fit 尺寸；解锁后左上拖动恢复；刷新页面后锁定与自动整理均回默认关闭，继续存档正常。按仓库约定未自动跑 build，请手动 `pnpm run build:拼图` 生成 `result/拼图/index.html`。

### 2026-12-24 调整：画框右侧留出零散拼图缓冲区

- 用户反馈：左上拼图区域在示例图左边可以临时放零散拼图，但放到右边会被自动挪进拼图内或右下方。根因：`getWorkspacePaneBoundaryX` 之前只在画框右侧留 `trayMinX - safeGap`（6 片时约 428 世界单位，小于一块拼图约 880 宽）；`handleGroupDrop` 对左栏落点按这条边界把整组夹回（抓取偏移越大夹得越多，实测右缘落点被左推 80 世界单位≈27px）；被夹进画框附近后还可能触发画框吸附/自动整理最近空位，看起来像被自动挪走。
- 修复：`scatter.getScatterMetrics` 现在同时算 `boundaryX`、`trayMinX`：`boundaryX = board.width + max(slotW, slotH) * 3`，即左上拼图板在画框右侧拥有约 3 个拼块槽位的零散拼图缓冲区；初始待拼区起点 `trayMinX = boundaryX + safeGap`。`getWorkspacePaneBoundaryX` 返回 `boundaryX`；`createScatteredGroups`、`getScatterArrangeSlots` 的 regionGap 同步后移，仍全部在边界右侧，横竖排布/seed 确定性不变。`engine.rearrangeScatterGroups(orientation, boundary = ...)` 可接收场景的 `paneBoundaryX`，scene 改为传 `this.paneBoundaryX`。
- 旧存档迁移（必须）：新增 `SavedSession.scatterLayoutVersion?: number`（当前 `2`，`buildSavedSession` 写入；v5 校验只允许 2 或缺省）。旧记录没有该字段时，`useJigsawGame.launchRuntime` 在 `JigsawEngine.restore` 前调用 `migrateLegacyScatterLayout(board, groups, frames)`：按旧公式 `max(board.width+gap, board.width+0.65*slot-safeGap)` 重新算旧边界，把中心在旧边界右侧的非托盘组整体右移 `newBoundary - legacyBoundary`，左栏组与托盘组不动，右栏命名框一起平移；随后 `handleContinue` 末尾的 `persistNow` 写回版本 2，之后不再迁移。保留相对布局、组内 rotation/flipped、步数、进度。
- 小地图导航：`scene.centerOnWorld` 在两个左右视口都包含世界点时按 `paneBoundaryX` 优先选对应栏（左栏视口现在可能伸过分界线）；仅当带边界过滤后无候选时才退回原来的包含集合。
- 验证：`vue-tsc --noEmit` 通过；纯模型 6/12/32/300 片校验 `boundary - board.width >= 最大拼块宽`、横竖初始散落都在 boundary 右侧且无重叠、整理槽位仍 ≥ boundary；模拟旧存档迁移：旧待拼区组精确还原到迁移前位置，左栏组/托盘组/左框不动、右框跟随右移。headless Chrome 6 片简单：画框内右半/画框右侧 pane 边缘/右下角三处放下，世界坐标偏差均 ≤6（≈2px 取整误差），不再被夹回（修复前右缘落点漂移 -80 世界单位）；注入去掉版本且待拼区左移的旧格式存档后继续，3 个待拼区拼图均回到原坐标（dx=0、dy=0），3 个左栏拼图不动，存档写回 `scatterLayoutVersion: 2`。按仓库约定未自动跑 build，请手动 `pnpm run build:拼图` 验收。

### 2026-12-24 修复：分组托盘只剩一两块时继续游戏被放大到整栏

- 用户反馈：分组区域只剩一两张拼图时，暂存返回首页再继续，拼图被放大得很大且无法缩小。根因有两条：
  1. `PaneCamera.fit` 按“内容填满窗格”算比例：托盘只有 1–2 块时 fit 比例约 0.7，一块就被画到约 600px；同时 `minScale = scale * 0.72` 只允许缩到适应比例的 72%，看起来缩不回去。
  2. 场景构造时在 `fitAll()` **之前**把 `right` 相机复制给 `tray-1`；此时 `right` 还没 fit，是默认 scale 1 的 identity，所以默认托盘初始相机是 1:1（新局 6 片时待拼区约 0.15）。拖进托盘的拼图会按 1:1 巨大尺寸显示，跨尺度抓取也错位。
- 相机：`PaneCamera.fitScaleFor(bounds)` 拆出只算比例；`fit(bounds, { maxScale })` 可限制最多放大到的比例，`minScale = Math.max(0.02, scale * 0.2)`（可从适应比例继续缩小到 20%，约 5 倍）。
- `scene.fitAll()`：依次 fit `left`（画框，无上限）→ fit `right`（有内容时上限=画框适配比例；无内容则复制 left 相机）→ 每个托盘（有内容时 fit 且上限=`getRightFitScale()`：待拼区内容自身的适配比例并以画框适配比例为上限，待拼区为空时退回画框比例；无内容则复制 right 相机）。删掉构造器在 fit 前复制 right→托盘 的循环。`fitActivePane`、`arrangeScatter` 用的 `fitPane` 都复用 `fitPaneToContent`（返回是否适配）；空窗格不再被 fit 成 identity。
- 效果：新局默认托盘相机与待拼区同尺度（6 片简单约 0.1408 而非 1），拖入托盘尺寸/抓取正常；2 块托盘退出→继续前后同为 0.1408（不再放大）；10 格滚轮可从 0.1408 缩到 0.0543（旧下限约 0.101）；“适应”回到上限 0.1334 而非撑满整栏；待拼区清空后继续，右窗格复制画框相机（0.3453）、托盘按 6 块内容 fit（0.1849），无异常。
- 验证：`vue-tsc --noEmit` 通过；headless Chrome 实测 1440×900（新局 6 片简单、拖 2 块到托盘、暂存返回首页、继续；以及把 6 块全放托盘后继续）无 console 异常；截图对比退出前与继续后托盘内 2 块位置/尺寸一致。按仓库约定未自动跑 build，请手动 `pnpm run build:拼图` 验收。

### 2026-12-25 新增：锁定角块

- useJigsawGame: `cornerLock` ref（默认 false，会话内不存档）、`handleToggleCornerLock`；新场景创建调用 `scene.setCornerLock(cornerLock.value)`。App/PlayView prop/emit；顶栏 tool-button--corner-lock（i-lock）。
- scene: `cornerLock` 状态、`setCornerLock`、`getLockedCornerPieceIds`/`groupHasLockedCorner`（动态按当前组算，不存名单）。锁定条件：原始角块（edgeMarkKind corner）、完成区 left 且无 trayId、rotation=0、!flipped、|x/y|<=0.01。包含锁定角的整组不可拖/转/翻/框拖/自动整理；dragstart、rotateGroup、flipGroup、doubleclick、handleFrameDragStart、spreadFrameOverlaps、afterMove、enableAutoResolveOverlaps 已加保护。双击仅拒绝锁定角本身，其他块仍可拆；关闭开关全部解锁。
- 验证：vue-tsc 通过；agent 按 AGENTS 约定未自动 build/提交产物，需用户构建验收。

### 2026-12-25 调整：锁定角块默认开启

- `cornerLock = ref(true)`；新场景 setCornerLock(true)；按钮默认激活；可手动关闭；不写入存档。

### 2026-12-25 新增：直播模式（随机编号 + 查找）

- `jigsaw/liveNumbers.ts`: `createPieceNumbers(count, seed)` 随机 1..N 映射，独立盐值，基于存档 seed 稳定；不新增存档字段。
- `useJigsawGame`: `liveMode` ref 默认 false、`handleToggleLiveMode`、`handleFindPieceByNumber`；场景创建 setPieceNumbering(...)、setLiveMode(liveMode)。App/PlayView prop/emit `live-mode`/`toggle-live-mode`/`find-piece-by-number`；顶栏 `.tool-button--live`、HUD `.live-find` 输入（仅开启时）。
- scene: `setPieceNumbering`、`setLiveMode`、`focusPieceByNumber`、`syncLiveNumberLabels`、`createNumberLabel`、`showSearchHighlight`、`clearSearchHighlight`；标签仅单块组显示，Konva.Text 半透明+描边+外发光，upright、不拦截鼠标、noGroupStyle；查找读反向 number→piece 映射，切所属窗格、居中、短边<64px 自动放大；金环+强光+放大数字高亮约4.2秒，相关移动/拆合/整理时清除。applyPlacementsToShapes 更新标签/搜索环位置；sceneAppearance/缓存跳过 noGroupStyle 节点。
- 验证：vue-tsc 通过；liveNumbers 纯模型自测唯一/确定/非顺序；AGENTS 要求用户手动 build 验收。
