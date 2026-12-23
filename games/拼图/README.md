# 拼图开发导航

> 面向后续人类与 AI 开发者的文件地图、关键不变量和改动清单。
> 当前核心功能在 2026-12-23 已验收稳定：上传 / 预设 / Ctrl+V 粘贴截图、双栏独立视口、命名分组、移出重叠、自动整理、小地图、多局暂存。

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
| `src/jigsaw/types.ts` | 全项目数据类型：`Rect`、`Difficulty`、`PaneId`/`PaneView`/`PaneViewports`、`PuzzleGroup`、`PuzzleFrame`、`MinimapGeometry` 等 |
| `src/jigsaw/grid.ts` | 根据图片比例和目标片数选实际行列、推荐片数；范围 6–300 |
| `src/jigsaw/outline.ts` | 拼块轮廓和世界路径几何（`createBoardGeometry`、`board.pieces` 的 bbox/pathData） |
| `src/jigsaw/engine.ts` | 纯规则引擎：组移动/置顶、吸附 `planSnap`、落定合并 `applyDrop`、双击拆片 `detachPiece`、命名分组框、进度与完成、移出重叠/最近空位、序列化 |
| `src/jigsaw/scatter.ts` | 初始摆放（左画框右拼块网格，seed 确定）和两栏世界边界 `getWorkspacePaneBoundaryX` |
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
- **保存格式不含栏字段**：世界坐标决定归属，刷新/继续时按当前边界重新归栏。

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

### 3. 拖动生命周期和动画

- `createGroupView` 给每组节点绑定 mousedown/dragstart/dragmove/dragend/dblclick。
- `beginGroupDrag` 记录来源栏、起始世界指针（来源栏相机换算）、最后横向移动方向；节点移到 `dragCamera`。`recordGroupDrag` 更新方向。
- `handleGroupDrop` 确定目标栏、换算目标世界坐标和抓取偏移、夹紧包围盒、把节点移回目标栏 `pieceCamera`，然后 `registerMove()` → `planSnap` → `applyDrop` / `animateSnapDrop` → `settle...` → `afterMove`。
- `afterMove` 仅在自动整理开启时做局部最近空位检查（带边界），补间结束才回调 `onAction`；`finishSpread` 的按钮去重叠也播放补间，并在完成后 `fitActivePane`。
- `busy` 期间禁止新拖动/整理；`activeTweens` 清理。`animateGroupChanges` 用“视图偏移旧位置−新位置 → 0”的补间方式。
- 不要假设节点永远在 `this.layer` 直接子级；结构是 `layer > 左/右 clipPiece > pieceCamera > group node`，拖动时短暂在 `dragLayer > dragCamera`。

### 4. 分组框

- `createFrameView` 按框中心归栏：背景加入对应 `pane.frameBackdrop`，标题加入对应 `pane.frameCamera`。`updateFrameChromeScale` 用**该栏相机缩放**做 inverse，标题屏幕大小固定。
- 标题拖动 `handleFrameDragMove/End` 会按当前栏边界和成员包围盒夹紧 dx，不能把框带进另一栏。`syncFrames` 在框创建/改名/删除/整理重建时销毁重建全部标题与背景。
- 分组框按钮“去重叠”回调 `onFrameSpreadRequest` → `useJigsawGame.handleFrameSpread` → `scene.spreadFrameOverlaps`（当前使用引擎原有按框方形化/边侧放置逻辑；它仍不知道两栏，若未来出现跨栏边缘问题，需要像最近空位一样加边界约束）。
- 框选只在激活栏生效：`FrameDrawOverlay` 的 `screen` 是激活栏屏幕矩形，坐标 = `viewport.x + (localX - screen.x) / screen.width * viewport.width`。

### 5. 节点缓存和性能

- 当前所有可玩片数（`engine.total >= 6`）都启用拼块位图缓存。`refreshGroupStyle` 在应用样式后对子 `Konva.Path` 调 `cache({ pixelRatio })`；任何改拼块外观的操作都必须经过它，否则样式不会刷新或会使用旧缓存。
- 双击拆片销毁旧 Path 释放缓存；合并时子节点 moveTo 保留缓存。
- 平移/缩放渲染性能依赖缓存，但引擎的 `relocateGroupToNearestFree` 是 32 方向环形搜索、每候选扫障碍；300 片可用，继续扩到千片要考虑空间索引。

### 6. 存档、图片和剪贴板

- `SavedSession` 当前是 v4（含 `frames`）；增加持久字段要升版本、在 `storage/session/useJigsawGame` 迁移旧版本并更新规格。
- 图片整个流程本地完成：`loadCustomFile` / `loadPreset` / `loadSavedCustomImage` 受 30MB、60MP、最长边 2560 等限制。
- Ctrl+V 在 `App.vue` 的 `handlePaste` 中处理：仅首页/设置页、非加载中、非输入/可编辑焦点、无 dialog 时读取；`clipboardImageFile` 取 `items` 的 image 文件，回退 `files`，命名为“剪贴板截图”，走同一个 `chooseFile`。
- 自动整理开关 `autoResolveOverlaps` 只存在页面内存，不写存档；新场景创建时如果为 true 会调用 `enableAutoResolveOverlaps`。

## 常见改动从哪里下手

| 想改什么 | 主入口 | 还要看/注意 |
| --- | --- | --- |
| 新难度/吸附规则 | `engine.ts`（`planSnap`/`planEasySnap`/`planHardSnap`/`applyDrop`）、`types.ts`、规格 | `useJigsawGame.createRuntime` 传 difficulty；SetupView/PlayView 文案；旧存档兼容 |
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
- 右栏拼图拖过中线：预览跨栏可见；落左栏可吸附/合并，落右栏回空位；落在分隔线时整组自动进正确栏且不压线；走错区域松手取消。拖完两栏相机不动。
- 顶栏“移出重叠”只整理当前激活栏；自动整理开启后已有重叠分别清理，之后拖动只检查本次移动组；分组框/框选/标题栏拖动不跨栏；小地图两栏视口高亮。
- 点选/拆分/合并/提示/计时/步数/保存/继续/重新打散/复制粘贴截图不回归；1024px 宽度分栏可用，分隔条拖动/双击复位正常。
- 只把源码、spec/plan、文档和由 `pnpm run build:拼图` 生成的 `result/拼图/index.html` 一起提交；不要动用户自己的 `.opencode.json` / `opencode.jsonc`。
