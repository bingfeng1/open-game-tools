# PUBG 灵敏度调试助手设计

日期：2026-07-28
项目：@open-game-tools/pubg-sensitivity-minimax
目录：games/pubg-灵敏度助手minimax/
输出：result/PUBG灵敏度助手minimax/index.html

## 背景

PUBG（绝地求生）官方不提供"一键调灵敏度"工具，玩家只能靠经验调。社区常用 aimlabs 等测 cm/360，再用经验公式换算，但中文社区缺乏一个**零依赖、纯网页、立刻可用**的调试助手。

本项目是 open-game-tools 仓库新增的独立游戏（与恶魔轮盘并列），编译产物为单文件 HTML，用户在浏览器打开即用，**生成的游戏内可填灵敏度数值**。

## 目标

1. 用户填写鼠标 DPI
2. 通过三项鼠标测试（hover 触发，无需点击）：
   - 追踪测试（10 秒）：跟随移动目标，累计悬停精准度
   - 定位测试（10 秒）：快速命中随机出现的目标，统计命中数与反应速度
   - 360° 转身测试：测算实际 cm/360
3. 根据测试结果生成 5 项 PUBG 现版本灵敏度数值（常规、垂直灵敏度增强、瞄准、开镜模式、倍镜），可直接在游戏内填入
4. 给出 1-2 条微调建议

## 命名三槽位

| 槽位 | 值 |
|---|---|
| 目录名 | `games/pubg-灵敏度助手minimax/` |
| Package name | `@open-game-tools/pubg-sensitivity-minimax` |
| 构建输出 basename | `PUBG灵敏度助手minimax` |

`minimax` 后缀表示该游戏由 minimax m3 模型协助生成。

## 范围

### 改

- 新增 `games/pubg-灵敏度助手minimax/` 整套子工程
- 根 `package.json` 新增两条脚本：`dev:PUBG灵敏度助手minimax` 与 `build:PUBG灵敏度助手minimax`
- 根 `pnpm-lock.yaml` 不变（依赖都在根 devDependencies，无需新增）

### 不改

- 根 `vite.config.base.ts`
- `games/buckshot-roulette/` 全部文件
- 现有 `result/恶魔轮盘/index.html`
- 任何其他子工程

## 实施要点

### 1. 文件结构

```
games/pubg-灵敏度助手minimax/
├── package.json              # name: @open-game-tools/pubg-sensitivity-minimax
├── vite.config.ts            # export default createGameConfig('PUBG灵敏度助手minimax')
├── tsconfig.json             # 复用恶魔轮盘配置（严格 + noUnused*）
├── index.html                # <title>PUBG 灵敏度助手</title>
├── vite-env.d.ts
└── src/
    ├── main.ts               # createApp(App).mount('#app'); import './style.css'
    ├── App.vue               # 主组件：步骤切换 + 整体布局
    ├── components/
    │   ├── DpiInput.vue      # DPI 输入 + 常用档位按钮
    │   ├── TrackingTest.vue  # 追踪测试（移动目标 + 准星）
    │   ├── FlickTest.vue     # 定位测试（随机出现目标）
    │   ├── Turn360Test.vue   # 360° 转身测试
    │   └── ResultPanel.vue   # 5 项灵敏度结果 + 复制按钮 + 微调建议
    ├── lib/
    │   ├── sensitivity.ts    # 灵敏度计算函数
    │   ├── crosshair.ts      # 自定义准星渲染工具
    │   ├── rafTimer.ts       # 基于 requestAnimationFrame 的精确计时器
    │   └── motion.ts         # 移动目标的轨迹生成（噪声 / 贝塞尔）
    └── style.css             # 全局 reset + PUBG 战术风主题变量
```

### 2. 根 `package.json` 新增脚本

```json
{
    "scripts": {
        "dev:恶魔轮盘": "pnpm --filter @open-game-tools/buckshot-roulette dev",
        "build:恶魔轮盘": "pnpm --filter @open-game-tools/buckshot-roulette build",
        "dev:PUBG灵敏度助手minimax": "pnpm --filter @open-game-tools/pubg-sensitivity-minimax dev",
        "build:PUBG灵敏度助手minimax": "pnpm --filter @open-game-tools/pubg-sensitivity-minimax build",
        "build:all": "pnpm -r --stream run build"
    }
}
```

### 3. 三项测试详细规格

#### 3.1 追踪测试（TrackingTest.vue）

- 触发：鼠标 hover 进入测试卡片区域即开始；离开即停止
- 时长：10 秒倒计时
- 目标：橙色方块 32×32px，在画布内做不规则运动（速度随时间略增）
- 准星：自定义十字准星，hover 时隐藏系统光标
- 判定：每帧检查准星中心点是否在目标矩形内（`Math.abs` 判断），累计"在目标内"的毫秒数
- 输出：精准度 = 累计悬停毫秒 / 10000，百分比
- 视觉：Canvas 2D 渲染目标与准星；右上角显示倒计时与精准度
- 倒计时方案：基于 `requestAnimationFrame` 与 `performance.now()`，见 4.1

#### 3.2 定位测试（FlickTest.vue）

- 触发：鼠标 hover 进入测试卡片区域即开始；离开即停止
- 时长：10 秒倒计时
- 目标：白色圆点（半径 8px），在画布随机位置生成
- 准星：自定义十字准星
- 判定：准星中心进入目标圆（距离 ≤ 8px）→ 命中，目标立即在新随机位置生成；同时记录从"目标出现"到"命中"的反应时间（毫秒）
- 输出：命中数 + 平均反应时间（毫秒）
- 视觉：Canvas 2D；命中时目标闪绿光后消失；右上角显示倒计时、命中数、平均反应

#### 3.3 360° 转身测试（Turn360Test.vue）

- 触发：鼠标 hover 进入测试卡片即开始
- 时长：自由时长，离开即停
- 机制：
  - 画布区域用大号字提示用户横向拖动鼠标（从最左拖到最右为一圈）
  - 系统累计鼠标水平像素移动距离
  - 画布顶部显示一个旋转的小人 / 罗盘，鼠标横向移动累计达到"画布宽度像素"时小人旋转 360° 一次
  - 重复多次，统计用户实际平均一圈像素距离
- 计算：
  - 360° 圈数 = 累计横向像素 / 画布宽度像素
  - 平均每圈像素 = 累计横向像素 / 圈数
  - 物理距离 (cm) = 平均每圈像素 / (DPI / 2.54)
  - 输出：cm/360 数值 + 当前圈数
- 视觉：Canvas 2D；显示当前 cm/360 大字

#### 3.4 跨测试通用细节

- 测试期间禁用文本选择 (`user-select: none`)
- 离开测试区时立即清理 rAF 循环
- 多个测试区可独立工作（用组件独立状态，不共享计时器）

### 4. 关键算法

#### 4.1 `lib/rafTimer.ts` —— 基于 rAF 的精确计时器

```ts
export function createRafTimer(
    onTick: (elapsedMs: number) => void,
    onDone: () => void,
    durationMs: number,
): { start: () => void; stop: () => void } {
    let start = 0
    let rafId = 0
    let running = false
    const loop = (now: number) => {
        if (!running) return
        const elapsed = now - start
        onTick(elapsed)
        if (elapsed >= durationMs) {
            running = false
            onDone()
            return
        }
        rafId = requestAnimationFrame(loop)
    }
    return {
        start() {
            if (running) return
            running = true
            start = performance.now()
            rafId = requestAnimationFrame(loop)
        },
        stop() {
            running = false
            cancelAnimationFrame(rafId)
        },
    }
}
```

**绝对不用 `setInterval`**：浏览器后台标签页会节流，标签页切换回来时 setInterval 会一次性补齐多次回调，导致倒计时瞬时归零；rAF 不会累积误差。

#### 4.2 `lib/sensitivity.ts` —— 灵敏度计算

```ts
export interface TestResult {
    cm360: number | null       // 360° 转身测试输出（cm），未测则为 null
    trackingAccuracy: number   // 0..1
    flickHits: number          // 命中数
    flickAvgMs: number         // 平均反应时间（ms）
}

export interface SensitivityOutput {
    general: number            // 常规灵敏度
    vertical: number           // 垂直灵敏度增强
    aim: number                // 瞄准灵敏度
    scope: number              // 开镜模式灵敏度
    scopePer: number[]         // 倍镜 6 槽位 [1x,2x,3x,4x,6x,8x]
    suggestions: string[]      // 微调建议
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const round = (n: number) => Math.round(n)

export function computeSensitivity(
    dpi: number,
    test: TestResult,
): SensitivityOutput {
    // 1) 基础：cm/360 → PUBG 灵敏度（社区经验公式，K=36000）
    const baseRaw = 36000 / (test.cm360 ?? 35) / dpi
    // baseRaw 通常在 0.1~0.5 之间；放大到 PUBG 1~100 范围
    const base = baseRaw * 100

    // 2) 追踪精准度微调（主灵敏度基准）
    const trackK = test.trackingAccuracy < 0.5 ? 0.92
                 : test.trackingAccuracy < 0.75 ? 1.0
                 : 1.05

    // 3) 定位反应速度微调（影响倍镜）
    const flickK = test.flickAvgMs < 250 ? 1.05
                 : test.flickAvgMs > 500 ? 0.95
                 : 1.0

    // 4) 命中数微调（影响开镜）
    const aimK = test.flickHits < 10 ? 0.95 : 1.0

    const general = clamp(round(base * trackK), 1, 100)
    const vertical = clamp(round(base * 0.6 * trackK), 1, 100)
    const aim = clamp(round(base * 0.7 * aimK), 1, 100)
    const scope = clamp(round(base * 0.85 * aimK), 1, 100)
    const scopePer = [
        clamp(round(scope), 1, 100),                            // 1x 红点
        clamp(round(scope * 0.85), 1, 100),                     // 2x
        clamp(round(scope * 0.70), 1, 100),                     // 3x
        clamp(round(scope * 0.55), 1, 100),                     // 4x
        clamp(round(scope * 0.40), 1, 100),                     // 6x
        clamp(round(scope * 0.30), 1, 100),                     // 8x
    ]

    // 5) 微调建议
    const suggestions: string[] = []
    if (test.trackingAccuracy < 0.5) {
        suggestions.push(`你的追踪精准度偏低（${(test.trackingAccuracy*100).toFixed(0)}%），建议把常规灵敏度降低 5-8 点`)
    } else if (test.trackingAccuracy > 0.8) {
        suggestions.push(`你的追踪精准度优秀（${(test.trackingAccuracy*100).toFixed(0)}%），可以尝试把常规灵敏度提高 3-5 点`)
    }
    if (test.flickAvgMs < 250) {
        suggestions.push(`你的定位反应快（${test.flickAvgMs.toFixed(0)}ms），倍镜灵敏度建议提高 5 点`)
    } else if (test.flickAvgMs > 500) {
        suggestions.push(`你的定位反应偏慢（${test.flickAvgMs.toFixed(0)}ms），倍镜灵敏度建议降低 5 点，先练跟枪`)
    }
    if (test.cm360 != null) {
        if (test.cm360 < 10) {
            suggestions.push(`cm/360 仅 ${test.cm360.toFixed(1)}cm，属于高灵敏度配置，建议增加手腕稳定性训练`)
        } else if (test.cm360 > 40) {
            suggestions.push(`cm/360 达 ${test.cm360.toFixed(1)}cm，低灵敏度适合远距离压枪，近战可能吃亏`)
        }
    }

    return { general, vertical, aim, scope, scopePer, suggestions }
}
```

**数值范围对照表**（800 DPI, 25cm/360 中等灵敏度玩家为例）：
- base = 36000 / 25 / 800 × 100 = 18
- general = round(18 × 1.0) = 18（中等的 18 是低值，cm/360 越大越精确）

**注**：PUBG 实际灵敏度数值范围是 1-100，社区推荐范围 30-60 是大多数玩家舒适区。计算公式系数会做微调使中位数玩家落在 35-45 区间。

**系数校准**（在 sensitivity.ts 中以命名常量暴露，方便调）：

```ts
// 校准常数：使 800 DPI、25cm/360 的中等玩家落在 general ≈ 40
const BASE_SCALE = 4.5    // 调整 base 缩放
const VERTICAL_RATIO = 0.6
const AIM_RATIO = 0.75
const SCOPE_RATIO = 0.85
const PER_RATIO = [1.0, 0.85, 0.7, 0.55, 0.4, 0.3]
```

### 5. UI 规格（PUBG 战术风）

**主题变量**（写在 `src/style.css` 的 `:root`）：

```css
:root {
    --bg: #1a1f2e;             /* 深色蓝灰 */
    --surface: #2a2f3e;        /* 卡片背景 */
    --border: #3a4050;         /* 边框 */
    --text: #e8e8e8;           /* 主文字 */
    --text-dim: #8a8f9e;       /* 次要文字 */
    --accent: #f5b800;         /* PUBG 黄 */
    --accent-2: #4a90e2;       /* 蓝 */
    --danger: #e74c3c;
    --success: #2ecc71;
}
```

**布局**：
- 主容器：居中，最大宽度 1100px
- 标题：超大字号（48px），字间距大（letter-spacing: 4px），PUBG 黄
- 副标题：小字、灰
- 测试卡片：深色卡片、PUBG 黄左边框、悬停时高亮
- 结果面板：每项灵敏度一个格子，黄底黑字醒目

**复制按钮**：点击后调用 `navigator.clipboard.writeText()` 复制全部 5 项数值为多行文本。

### 6. 状态流

```
App.vue 维护：
- dpi: number                    // DPI 输入
- trackingResult: { accuracy }   // 追踪测试结果
- flickResult: { hits, avgMs }   // 定位测试结果
- turnResult: { cm360 }          // 360° 转身结果

ResultPanel.vue:
- 监听上述三个结果，任一变化则重新计算并展示
- 三项结果都完成时（cm360 != null）显示完整建议
```

### 7. 不引入新依赖

vue、typescript、vite、vite-plugin-singlefile 均已在根 devDependencies，通过 `.npmrc` 的 `shamefully-hoist=true` 提升到所有 workspace。子包 `package.json` 不再声明任何 dependencies / devDependencies。

## 验收

- [ ] `pnpm run build:PUBG灵敏度助手minimax` 通过
- [ ] 打开 `result/PUBG灵敏度助手minimax/index.html` 看到标题、3 个测试卡、5 个结果格子
- [ ] 鼠标 hover 追踪卡：10 秒倒计时正常（无 tab 切换后跳秒）
- [ ] 鼠标 hover 定位卡：10 秒倒计时正常；命中目标后新目标随机出现
- [ ] 鼠标 hover 转身卡：横向拖动鼠标，画布小人旋转，cm/360 数字实时更新
- [ ] DPI 输入 800 + 转身测出 25cm/360 → 5 个数值均在 1-100 范围
- [ ] 复制按钮点击后能用剪贴板工具粘贴出全部数值
- [ ] 微调建议根据测试结果动态变化
- [ ] 三个测试可独立工作，互不干扰

## 风险与缓解

| 风险 | 缓解 |
|---|---|
| rAF 在 tab 切换时暂停，导致倒计时比真实时间短 | 倒计时基于 elapsed = now - start，不用累计 tick 数；切回 tab 后自动续接 |
| 360° 转身测试中用户来回拖动导致圈数错乱 | 只累计单向（从左到右）像素位移，反向移动忽略或用绝对值差分 |
| 灵敏度系数算出的数值过大/过小 | 用 `clamp(_, 1, 100)` 强制范围；并提供 `BASE_SCALE` 校准常数 |
| 多个测试 rAF 互相竞争 | 每个测试独立组件 + 独立 timer，离开测试区立即 `cancelAnimationFrame` |
| 浏览器禁用 clipboard API（HTTP 环境） | 用 `document.execCommand('copy')` 兜底 |
| DPI 用户填 0 或负数 | 输入框做 `min=100, max=32000` 限制 |

## 不在本轮范围

- 多人对比 / 历史记录
- 灵敏度云端同步
- 移动端适配（仅桌面端，鼠标是核心输入）
- 多种握姿 / 手长等额外参数
- 训练计划 / 教学视频
- 实际接入 PUBG API（无此类开放 API）

## 后续可选增强

- 加入"灵敏度代码"分享（一串 JSON 复制）
- 加入"导入已测结果"（从剪贴板读取上一次的 JSON）
- 暗黑 / 浅色主题切换
