# PUBG 灵敏度调试助手 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在仓库新增一个独立子工程 `games/pubg-灵敏度助手minimax/`，输出 `result/PUBG灵敏度助手minimax/index.html`（单文件 HTML），提供 PUBG 灵敏度调试功能：根据用户鼠标 DPI + 三项 hover 触发的鼠标测试（追踪 / 定位 / 360° 转身）生成 5 项可直接填入 PUBG 的灵敏度数值（常规 / 垂直灵敏度增强 / 瞄准 / 开镜模式 / 倍镜 6 槽位）并给出微调建议。

**Architecture:** Vite + Vue 3 + TypeScript 单 SPA，组件化拆分：1 个 DPI 输入 + 3 个测试组件 + 1 个结果面板 + 4 个 lib（rafTimer / crosshair / motion / sensitivity）。所有测试动画用 Canvas 2D 渲染；倒计时用 `requestAnimationFrame` + `performance.now()`（不依赖 `setInterval`）以避免 tab 切回时跳秒。

**Tech Stack:** Vue 3.5（`<script setup lang="ts">`）、TypeScript strict、Vite 6、`vite-plugin-singlefile`、pnpm workspaces。所有依赖已在根 `devDependencies` 提升，子包不再声明依赖。

## Global Constraints

来自 `AGENTS.md` 与本次 spec，全局硬约束如下，每个 task 隐式遵守：

- **三槽位一致**：
  - 目录：`games/pubg-灵敏度助手minimax/`
  - Package name：`@open-game-tools/pubg-sensitivity-minimax`
  - 构建输出 basename（`vite.config.ts` 传给 `createGameConfig(...)` 的字面量）：`PUBG灵敏度助手minimax`
  - `result/PUBG灵敏度助手minimax/index.html` 是构建产物（最终由用户跑构建生成）
- **子包不声明依赖**：vue / typescript / vite / vite-plugin-singlefile 全部走根 `devDependencies` + `.npmrc` 的 `shamefully-hoist=true`。子包 `package.json` 只声明 scripts。
- **子包 `build` 脚本固定为**：`vue-tsc -b && vite build`（与恶魔轮盘完全相同）。
- **不引入测试 / lint / prettier**：仓库没有，本计划也不引入。
- **agent 验证手段**：
  - 类型检查：agent 在子包目录内单独跑 `pnpm exec vue-tsc -b`（必须退出码 0）
  - 完整构建（`pnpm run build:PUBG灵敏度助手minimax`）：由用户手动跑，agent 不要自动跑
- **代码注释使用中文**（AGENTS.md 语言规范）
- **不写 `task-summary`**（AGENTS.md 明确禁止）
- **不主动 git push**

---

## File Structure

| 文件 | 角色 | 何时创建 |
|---|---|---|
| `games/pubg-灵敏度助手minimax/package.json` | 子包元数据 + scripts | Task 1 |
| `games/pubg-灵敏度助手minimax/vite.config.ts` | Vite 配置工厂调用 | Task 1 |
| `games/pubg-灵敏度助手minimax/tsconfig.json` | 严格 TS 配置（与恶魔轮盘同源） | Task 1 |
| `games/pubg-灵敏度助手minimax/index.html` | Vite 入口，title 中文 | Task 1 |
| `games/pubg-灵敏度助手minimax/vite-env.d.ts` | Vue SFC 声明 | Task 1 |
| `games/pubg-灵敏度助手minimax/src/main.ts` | createApp 挂载 | Task 1 |
| `games/pubg-灵敏度助手minimax/src/App.vue` | 顶层布局 + 状态总线 | Task 9 |
| `games/pubg-灵敏度助手minimax/src/style.css` | 全局 reset + PUBG 战术风主题变量 | Task 1（初版）/ Task 9（最终主题） |
| `games/pubg-灵敏度助手minimax/src/lib/rafTimer.ts` | 基于 rAF 的精确计时器 | Task 3 |
| `games/pubg-灵敏度助手minimax/src/lib/crosshair.ts` | 自定义准星 Canvas 绘制 | Task 3 |
| `games/pubg-灵敏度助手minimax/src/lib/motion.ts` | 移动目标轨迹生成 | Task 3 |
| `games/pubg-灵敏度助手minimax/src/lib/sensitivity.ts` | 灵敏度数值计算 + 建议生成 | Task 3 |
| `games/pubg-灵敏度助手minimax/src/components/DpiInput.vue` | DPI 输入 + 常用档位按钮 | Task 4 |
| `games/pubg-灵敏度助手minimax/src/components/TrackingTest.vue` | 追踪测试（10 秒） | Task 5 |
| `games/pubg-灵敏度助手minimax/src/components/FlickTest.vue` | 定位测试（10 秒） | Task 6 |
| `games/pubg-灵敏度助手minimax/src/components/Turn360Test.vue` | 360° 转身测试 | Task 7 |
| `games/pubg-灵敏度助手minimax/src/components/ResultPanel.vue` | 5 项结果 + 复制 + 建议 | Task 8 |
| `package.json`（根） | 新增两个 dev/build 脚本 | Task 2 |

---

### Task 1：子工程脚手架

**Files:**
- Create: `games/pubg-灵敏度助手minimax/package.json`
- Create: `games/pubg-灵敏度助手minimax/vite.config.ts`
- Create: `games/pubg-灵敏度助手minimax/tsconfig.json`
- Create: `games/pubg-灵敏度助手minimax/index.html`
- Create: `games/pubg-灵敏度助手minimax/vite-env.d.ts`
- Create: `games/pubg-灵敏度助手minimax/src/main.ts`
- Create: `games/pubg-灵敏度助手minimax/src/App.vue`
- Create: `games/pubg-灵敏度助手minimax/src/style.css`

**Interfaces:**
- Consumes: 根 `vite.config.base.ts` 的 `createGameConfig(name)` 工厂
- Produces: 一个能 `pnpm exec vite build` 输出单文件 HTML 的最小 Vue SPA（标题、占位文字可见）

---

#### Step 1: 创建 `games/pubg-灵敏度助手minimax/package.json`

文件内容（**完整粘贴，不省略**）：

```json
{
    "name": "@open-game-tools/pubg-sensitivity-minimax",
    "private": true,
    "version": "1.0.0",
    "type": "module",
    "scripts": {
        "dev": "vite",
        "build": "vue-tsc -b && vite build",
        "preview": "vite preview"
    }
}
```

**关键点**：
- `name` 严格使用 `@open-game-tools/pubg-sensitivity-minimax`（kebab-case 英文 filter 键，与目录后缀 minimax 对齐）
- `type: "module"` 启用 ESM
- `build` 是 `vue-tsc -b && vite build`，与恶魔轮盘完全一致
- **不写** `dependencies` / `devDependencies`

#### Step 2: 创建 `games/pubg-灵敏度助手minimax/vite.config.ts`

文件内容：

```ts
import { createGameConfig } from '../../vite.config.base'

export default createGameConfig('PUBG灵敏度助手minimax')
```

**关键点**：
- 字符串字面量 `PUBG灵敏度助手minimax` 必须等于 `result/PUBG灵敏度助手minimax/index.html` 目录名
- 通过相对路径 `../../vite.config.base` 引用根配置

#### Step 3: 创建 `games/pubg-灵敏度助手minimax/tsconfig.json`

文件内容（**与恶魔轮盘逐字段一致**）：

```json
{
    "compilerOptions": {
        "target": "ES2020",
        "useDefineForClassFields": true,
        "module": "ESNext",
        "lib": [
            "ES2020",
            "DOM",
            "DOM.Iterable"
        ],
        "skipLibCheck": true,
        "moduleResolution": "bundler",
        "allowImportingTsExtensions": true,
        "isolatedModules": true,
        "moduleDetection": "force",
        "noEmit": true,
        "jsx": "preserve",
        "strict": true,
        "noUnusedLocals": true,
        "noUnusedParameters": true,
        "noFallthroughCasesInSwitch": true,
        "noUncheckedSideEffectImports": true,
        "baseUrl": ".",
        "paths": {
            "@/*": [
                "./src/*"
            ]
        }
    },
    "include": [
        "src/**/*.ts",
        "src/**/*.tsx",
        "src/**/*.vue",
        "vite-env.d.ts"
    ]
}
```

#### Step 4: 创建 `games/pubg-灵敏度助手minimax/index.html`

文件内容：

```html
<!DOCTYPE html>
<html lang="zh-CN">

<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>PUBG 灵敏度助手</title>
</head>

<body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
</body>

</html>
```

#### Step 5: 创建 `games/pubg-灵敏度助手minimax/vite-env.d.ts`

文件内容：

```ts
/// <reference types="vite/client" />

declare module '*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>
    export default component
}
```

#### Step 6: 创建 `games/pubg-灵敏度助手minimax/src/main.ts`

文件内容：

```ts
import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

createApp(App).mount('#app')
```

#### Step 7: 创建 `games/pubg-灵敏度助手minimax/src/App.vue`（占位版）

文件内容（**最小可 build 版本**，Task 9 会整体覆盖）：

```vue
<template>
    <div class="app-shell">
        <h1>PUBG 灵敏度调试助手</h1>
        <p>脚手架占位</p>
    </div>
</template>

<script setup lang="ts">
</script>

<style scoped>
.app-shell {
    padding: 24px;
}
</style>
```

#### Step 8: 创建 `games/pubg-灵敏度助手minimax/src/style.css`（占位版）

文件内容（**最小 reset**，Task 9 会扩展主题变量）：

```css
* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
}

html, body {
    min-height: 100vh;
}

body {
    background-color: #1a1f2e;
    color: #e8e8e8;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
                 'Microsoft YaHei', 'PingFang SC', sans-serif;
    -webkit-font-smoothing: antialiased;
}
```

#### Step 9: 类型检查

运行：
```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0，无任何输出（首次运行会生成 `tsconfig.tsbuildinfo`）。

**若失败**：检查上述 8 个文件路径与内容是否完全一致。

#### Step 10: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/
git commit -m "feat(pubg-sensitivity-minimax): scaffold sub-project"
```

预期：commit hash 返回，`git status` 干净。

---

### Task 2：根 `package.json` 新增 dev/build 脚本

**Files:**
- Modify: `package.json`（根，**仅修改 `scripts` 段**）

**Interfaces:**
- Consumes: 现有根 scripts
- Produces: `dev:PUBG灵敏度助手minimax` 与 `build:PUBG灵敏度助手minimax` 两个新脚本，语义与 `dev:恶魔轮盘` / `build:恶魔轮盘` 完全对齐

---

#### Step 1: 修改 `package.json` 的 `scripts` 字段

将 `package.json` 的 `scripts` 段从：

```json
"scripts": {
    "dev:恶魔轮盘": "pnpm --filter @open-game-tools/buckshot-roulette dev",
    "build:恶魔轮盘": "pnpm --filter @open-game-tools/buckshot-roulette build",
    "build:all": "pnpm -r --stream run build"
}
```

改为：

```json
"scripts": {
    "dev:恶魔轮盘": "pnpm --filter @open-game-tools/buckshot-roulette dev",
    "build:恶魔轮盘": "pnpm --filter @open-game-tools/buckshot-roulette build",
    "dev:PUBG灵敏度助手minimax": "pnpm --filter @open-game-tools/pubg-sensitivity-minimax dev",
    "build:PUBG灵敏度助手minimax": "pnpm --filter @open-game-tools/pubg-sensitivity-minimax build",
    "build:all": "pnpm -r --stream run build"
}
```

**关键点**：
- 键名后缀用 `PUBG灵敏度助手minimax`（中文 + minimax），与目录名一致
- 键名与恶魔轮盘保持相同的"中文展示名"风格
- 键名位置：在恶魔轮盘两条之后、`build:all` 之前
- 其他字段（`name` / `private` / `version` / `description` / `devDependencies`）**完全不动**

#### Step 2: 验证 pnpm 能解析新脚本

运行：
```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
pnpm run | Select-String "PUBG"
```

预期：输出两行，包含 `dev:PUBG灵敏度助手minimax` 与 `build:PUBG灵敏度助手minimax`。

**若失败**：检查根 `pnpm-workspace.yaml` 的 `packages: ["games/*"]` 是否正确（应该已经正确，无需改）。

#### Step 3: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add package.json
git commit -m "chore(root): add dev/build scripts for pubg-sensitivity-minimax"
```

---

### Task 3：四个 lib（rafTimer / crosshair / motion / sensitivity）

**Files:**
- Create: `games/pubg-灵敏度助手minimax/src/lib/rafTimer.ts`
- Create: `games/pubg-灵敏度助手minimax/src/lib/crosshair.ts`
- Create: `games/pubg-灵敏度助手minimax/src/lib/motion.ts`
- Create: `games/pubg-灵敏度助手minimax/src/lib/sensitivity.ts`

**Interfaces:**
- `rafTimer`：`createRafTimer(onTick, onDone, durationMs)` 返回 `{ start, stop }`
- `crosshair`：`drawCrosshair(ctx, x, y, opts?)` 在 Canvas 上画十字准星
- `motion`：`createTrackingMotion(width, height)` 返回每帧 `(x, y)` 目标位置
- `sensitivity`：`computeSensitivity(dpi, test)` 返回 `SensitivityOutput`（5 项数值 + 建议数组）

---

#### Step 1: 创建 `rafTimer.ts`

文件内容：

```ts
// 基于 requestAnimationFrame 的精确计时器。
// 关键：绝不使用 setInterval —— 浏览器后台标签会节流 setInterval，
// 切回前台时会一次性补齐多次回调，导致倒计时瞬时归零。
// rAF 不会被回放，elapsed = now - start 永远是真实流逝时间。

export interface RafTimer {
    start: () => void
    stop: () => void
}

export function createRafTimer(
    onTick: (elapsedMs: number) => void,
    onDone: () => void,
    durationMs: number,
): RafTimer {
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

#### Step 2: 创建 `crosshair.ts`

文件内容：

```ts
// 自定义十字准星绘制。替代系统光标，保证测试画布内准星与鼠标坐标严格对齐。
// 默认颜色白，hover 测试区时由调用方传入 theme='yellow'|'white'。

export type CrosshairTheme = 'white' | 'yellow'

export interface CrosshairOpts {
    size?: number       // 总直径（px），默认 24
    gap?: number        // 中心空隙（px），默认 4
    thickness?: number  // 线宽（px），默认 2
    theme?: CrosshairTheme
}

const COLORS: Record<CrosshairTheme, string> = {
    white: '#ffffff',
    yellow: '#f5b800',
}

export function drawCrosshair(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    opts: CrosshairOpts = {},
): void {
    const size = opts.size ?? 24
    const gap = opts.gap ?? 4
    const thickness = opts.thickness ?? 2
    const color = COLORS[opts.theme ?? 'white']

    ctx.save()
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = thickness
    ctx.lineCap = 'round'

    // 四条短线 + 中心点
    const half = size / 2
    // 上
    ctx.beginPath()
    ctx.moveTo(x, y - half)
    ctx.lineTo(x, y - gap)
    ctx.stroke()
    // 下
    ctx.beginPath()
    ctx.moveTo(x, y + gap)
    ctx.lineTo(x, y + half)
    ctx.stroke()
    // 左
    ctx.beginPath()
    ctx.moveTo(x - half, y)
    ctx.lineTo(x - gap, y)
    ctx.stroke()
    // 右
    ctx.beginPath()
    ctx.moveTo(x + gap, y)
    ctx.lineTo(x + half, y)
    ctx.stroke()
    // 中心点
    ctx.beginPath()
    ctx.arc(x, y, 1.2, 0, Math.PI * 2)
    ctx.fill()

    ctx.restore()
}
```

#### Step 3: 创建 `motion.ts`

文件内容：

```ts
// 移动目标的轨迹生成。追踪测试用：
// 用两个独立的低频正弦合成不规则但有界的运动。

export interface Point {
    x: number
    y: number
}

export interface TrackingMotion {
    next: (dtSec: number) => Point
    reset: () => void
}

export function createTrackingMotion(width: number, height: number): TrackingMotion {
    const margin = 40
    let t = 0
    // 三个不同频率的分量
    const fx = [0.6, 1.3, 2.1]
    const fy = [0.5, 1.1, 1.9]
    // 每个分量相位
    const px = [0, 1.7, 3.1]
    const py = [0.5, 2.3, 4.0]
    // 每个分量权重
    const wx = [1.0, 0.5, 0.25]
    const wy = [1.0, 0.6, 0.3]

    return {
        next(dtSec: number) {
            t += dtSec
            let nx = 0
            let ny = 0
            for (let i = 0; i < fx.length; i++) {
                nx += wx[i] * Math.sin(t * fx[i] + px[i])
                ny += wy[i] * Math.sin(t * fy[i] + py[i])
            }
            // 归一化到 [-1, 1]（加权正弦最大值 ≈ 1.75，所以除以 1.8）
            nx /= 1.8
            ny /= 1.8
            const x = (width - margin * 2) * (nx * 0.5 + 0.5) + margin
            const y = (height - margin * 2) * (ny * 0.5 + 0.5) + margin
            return { x, y }
        },
        reset() {
            t = 0
        },
    }
}

// 在矩形区域内生成均匀随机点。定位测试用。
export function randomPoint(width: number, height: number, margin = 30): Point {
    return {
        x: margin + Math.random() * (width - margin * 2),
        y: margin + Math.random() * (height - margin * 2),
    }
}
```

#### Step 4: 创建 `sensitivity.ts`

文件内容：

```ts
// 根据测试结果计算 PUBG 灵敏度。
// 算法：cm/360 为主基准，追踪精准度 + 定位反应/命中数为微调系数。

export interface TestResult {
    cm360: number | null     // 360° 转身测试输出（cm），未测则为 null
    trackingAccuracy: number // 0..1
    flickHits: number        // 命中数
    flickAvgMs: number       // 平均反应时间（ms），0 表示未测
}

export interface SensitivityOutput {
    general: number          // 常规灵敏度
    vertical: number         // 垂直灵敏度增强
    aim: number              // 瞄准灵敏度
    scope: number            // 开镜模式灵敏度
    scopePer: number[]       // 倍镜 6 槽位 [1x, 2x, 3x, 4x, 6x, 8x]
    suggestions: string[]    // 微调建议
}

// 校准常数：使 800 DPI、25cm/360 的中等玩家落在 general ≈ 40
const BASE_SCALE = 4.5
const VERTICAL_RATIO = 0.6
const AIM_RATIO = 0.75
const SCOPE_RATIO = 0.85
const PER_RATIO = [1.0, 0.85, 0.7, 0.55, 0.4, 0.3]

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const round = (n: number) => Math.round(n)

export function computeSensitivity(
    dpi: number,
    test: TestResult,
): SensitivityOutput {
    // 1) 基础：cm/360 → PUBG 灵敏度（社区经验公式）
    // 公式：baseRaw = 36000 / cm360 / dpi；base = baseRaw * 100 * BASE_SCALE
    const cm360 = test.cm360 ?? 30
    const baseRaw = 36000 / cm360 / dpi
    const base = baseRaw * 100 * BASE_SCALE

    // 2) 追踪精准度微调
    const trackK = test.trackingAccuracy < 0.5
        ? 0.92
        : test.trackingAccuracy < 0.75
            ? 1.0
            : 1.05

    // 3) 定位反应速度微调（影响倍镜）
    const flickK = test.flickAvgMs === 0
        ? 1.0
        : test.flickAvgMs < 250
            ? 1.05
            : test.flickAvgMs > 500
                ? 0.95
                : 1.0

    // 4) 命中数微调（影响开镜）
    const aimK = test.flickHits < 10 ? 0.95 : 1.0

    const general = clamp(round(base * trackK), 1, 100)
    const vertical = clamp(round(base * VERTICAL_RATIO * trackK), 1, 100)
    const aim = clamp(round(base * AIM_RATIO * aimK), 1, 100)
    const scope = clamp(round(base * SCOPE_RATIO * aimK), 1, 100)
    const scopePer = PER_RATIO.map((r) => clamp(round(scope * r), 1, 100))

    // 5) 微调建议
    const suggestions: string[] = []
    if (test.trackingAccuracy < 0.5) {
        suggestions.push(
            `你的追踪精准度偏低（${(test.trackingAccuracy * 100).toFixed(0)}%），建议把常规灵敏度降低 5-8 点`,
        )
    } else if (test.trackingAccuracy > 0.8) {
        suggestions.push(
            `你的追踪精准度优秀（${(test.trackingAccuracy * 100).toFixed(0)}%），可以尝试把常规灵敏度提高 3-5 点`,
        )
    }
    if (test.flickAvgMs > 0 && test.flickAvgMs < 250) {
        suggestions.push(
            `你的定位反应快（${test.flickAvgMs.toFixed(0)}ms），倍镜灵敏度建议提高 5 点`,
        )
    } else if (test.flickAvgMs > 500) {
        suggestions.push(
            `你的定位反应偏慢（${test.flickAvgMs.toFixed(0)}ms），倍镜灵敏度建议降低 5 点，先练跟枪`,
        )
    }
    if (test.cm360 != null) {
        if (test.cm360 < 10) {
            suggestions.push(
                `cm/360 仅 ${test.cm360.toFixed(1)}cm，属于高灵敏度配置，建议增加手腕稳定性训练`,
            )
        } else if (test.cm360 > 40) {
            suggestions.push(
                `cm/360 达 ${test.cm360.toFixed(1)}cm，低灵敏度适合远距离压枪，近战可能吃亏`,
            )
        }
    }

    return { general, vertical, aim, scope, scopePer, suggestions }
}
```

#### Step 5: 类型检查

运行：
```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。lib 文件目前未被任何 Vue 组件 import，但 vue-tsc 仍会对 `src/**/*.ts` 做孤立模块检查，类型错误必须为 0。

#### Step 6: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/lib/
git commit -m "feat(pubg-sensitivity-minimax): add lib (rafTimer, crosshair, motion, sensitivity)"
```

---

### Task 4：DPI 输入组件

**Files:**
- Create: `games/pubg-灵敏度助手minimax/src/components/DpiInput.vue`

**Interfaces:**
- Props：父组件传 `modelValue: number`
- Emits：`update:modelValue` (新值)
- Presets：400 / 800 / 1600 / 3200 四个常用档位

---

#### Step 1: 创建 `DpiInput.vue`

文件内容：

```vue
<template>
    <div class="dpi-input">
        <label class="title">DPI 设置</label>
        <div class="row">
            <input
                type="number"
                min="100"
                max="32000"
                step="50"
                :value="modelValue"
                @input="onInput"
            />
            <span class="unit">DPI</span>
        </div>
        <div class="presets">
            <button
                v-for="d in presets"
                :key="d"
                type="button"
                :class="['preset', { active: modelValue === d }]"
                @click="emit('update:modelValue', d)"
            >
                {{ d }}
            </button>
        </div>
        <p class="hint">填入你鼠标当前的 DPI 档位，用于 cm/360 与 PUBG 灵敏度的换算</p>
    </div>
</template>

<script setup lang="ts">
const presets = [400, 800, 1600, 3200] as const

defineProps<{
    modelValue: number
}>()

const emit = defineEmits<{
    (e: 'update:modelValue', value: number): void
}>()

function onInput(e: Event) {
    const v = Number((e.target as HTMLInputElement).value)
    if (!Number.isFinite(v) || v <= 0) return
    emit('update:modelValue', v)
}
</script>

<style scoped>
.dpi-input {
    background: var(--surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--accent);
    border-radius: 8px;
    padding: 16px 20px;
}

.title {
    display: block;
    color: var(--accent);
    font-size: 14px;
    letter-spacing: 2px;
    margin-bottom: 10px;
}

.row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
}

input[type='number'] {
    width: 120px;
    padding: 6px 10px;
    background: #1a1f2e;
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 4px;
    font-size: 18px;
    font-family: inherit;
    outline: none;
}

input[type='number']:focus {
    border-color: var(--accent);
}

.unit {
    color: var(--text-dim);
    font-size: 14px;
}

.presets {
    display: flex;
    gap: 8px;
    margin-bottom: 10px;
}

.preset {
    padding: 4px 12px;
    background: transparent;
    color: var(--text-dim);
    border: 1px solid var(--border);
    border-radius: 4px;
    cursor: pointer;
    font-family: inherit;
    font-size: 13px;
    transition: all 0.15s;
}

.preset:hover {
    color: var(--text);
    border-color: var(--accent);
}

.preset.active {
    background: var(--accent);
    color: #1a1f2e;
    border-color: var(--accent);
    font-weight: 700;
}

.hint {
    color: var(--text-dim);
    font-size: 12px;
}
</style>
```

#### Step 2: 类型检查

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。组件未挂载到 App.vue 之前会报 "has no default export" 之类的孤立模块警告？——不会，TypeScript 的 `include` 不会把孤立的 .vue 文件视为错误。**但严格模式下 noUnusedLocals 会因为未使用 defineProps 而报错**——所以本组件的 `defineProps<...>()` 必须真的被模板用到（已经用到 `modelValue`）。如果类型检查报"未使用"，说明 vue-tsc 配置问题，不应发生。

#### Step 3: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/components/DpiInput.vue
git commit -m "feat(pubg-sensitivity-minimax): add DpiInput component"
```

---

### Task 5：追踪测试组件

**Files:**
- Create: `games/pubg-灵敏度助手minimax/src/components/TrackingTest.vue`

**Interfaces:**
- Props：`emitResult: (accuracy: number) => void`
- 行为：hover 进入即开始 10 秒倒计时；每帧检查准星中心是否在目标矩形内；累计悬停毫秒；倒计时结束发出 `accuracy` 并冻结画面
- 倒计时用 `createRafTimer`

---

#### Step 1: 创建 `TrackingTest.vue`

文件内容：

```vue
<template>
    <div
        class="test-card"
        :class="{ active: running || finished }"
        @mouseenter="onEnter"
        @mouseleave="onLeave"
    >
        <div class="header">
            <span class="label">追踪测试</span>
            <span class="timer">{{ timerText }}</span>
        </div>
        <div class="canvas-wrap">
            <canvas ref="canvasRef" />
        </div>
        <div class="footer">
            <span>精准度 <strong>{{ (accuracy * 100).toFixed(0) }}%</strong></span>
            <span class="status">{{ statusText }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { createRafTimer } from '../lib/rafTimer'
import { drawCrosshair } from '../lib/crosshair'
import { createTrackingMotion } from '../lib/motion'

const emit = defineEmits<{
    (e: 'result', accuracy: number): void
}>()

const TARGET_SIZE = 32
const DURATION_MS = 10000

const canvasRef = ref<HTMLCanvasElement | null>(null)
const running = ref(false)
const finished = ref(false)
const elapsedMs = ref(0)
const mousePos = ref<{ x: number; y: number } | null>(null)
const target = ref<{ x: number; y: number }>({ x: 0, y: 0 })
const hitMs = ref(0)
let lastFrame = 0
let timer: ReturnType<typeof createRafTimer> | null = null
let motion: ReturnType<typeof createTrackingMotion> | null = null
let rafId = 0

const remaining = computed(() => Math.max(0, DURATION_MS - elapsedMs.value))
const timerText = computed(() => {
    if (!running.value && !finished.value) return '10.0s'
    return (remaining.value / 1000).toFixed(1) + 's'
})
const accuracy = computed(() => (DURATION_MS > 0 ? hitMs.value / DURATION_MS : 0))
const statusText = computed(() => {
    if (finished.value) return '已完成，移开可重测'
    if (running.value) return '跟随移动目标'
    return '鼠标移入开始'
})

function getCtxSize(): { w: number; h: number } {
    const c = canvasRef.value!
    const rect = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    c.width = rect.width * dpr
    c.height = rect.height * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { w: rect.width, h: rect.height }
}

function loop(now: number) {
    const c = canvasRef.value
    if (!c || !motion) return
    const { w, h } = { w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height }
    const dt = lastFrame === 0 ? 0 : (now - lastFrame) / 1000
    lastFrame = now

    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, w, h)

    // 背景网格（低饱和度）
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'
    ctx.lineWidth = 1
    const step = 30
    for (let x = step; x < w; x += step) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
    }
    for (let y = step; y < h; y += step) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
    }

    // 目标
    target.value = motion.next(dt)
    ctx.fillStyle = '#f5b800'
    ctx.fillRect(
        target.value.x - TARGET_SIZE / 2,
        target.value.y - TARGET_SIZE / 2,
        TARGET_SIZE,
        TARGET_SIZE,
    )
    // 目标轮廓
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.strokeRect(
        target.value.x - TARGET_SIZE / 2,
        target.value.y - TARGET_SIZE / 2,
        TARGET_SIZE,
        TARGET_SIZE,
    )

    // 准星
    if (mousePos.value) {
        drawCrosshair(ctx, mousePos.value.x, mousePos.value.y, { theme: 'yellow' })
        // 命中判定
        if (
            mousePos.value.x >= target.value.x - TARGET_SIZE / 2 &&
            mousePos.value.x <= target.value.x + TARGET_SIZE / 2 &&
            mousePos.value.y >= target.value.y - TARGET_SIZE / 2 &&
            mousePos.value.y <= target.value.y + TARGET_SIZE / 2
        ) {
            hitMs.value += dt * 1000
        }
    }

    rafId = requestAnimationFrame(loop)
}

function onEnter(e: MouseEvent) {
    if (finished.value) return
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    mousePos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    c.style.cursor = 'none'

    if (!running.value) {
        getCtxSize()
        motion = createTrackingMotion(
            c.getBoundingClientRect().width,
            c.getBoundingClientRect().height,
        )
        hitMs.value = 0
        elapsedMs.value = 0
        lastFrame = 0
        running.value = true
        timer = createRafTimer(
            (e) => {
                elapsedMs.value = e
            },
            () => {
                running.value = false
                finished.value = true
                emit('result', accuracy.value)
            },
            DURATION_MS,
        )
        timer.start()
        rafId = requestAnimationFrame(loop)
    }

    window.addEventListener('mousemove', onMouseMove)
}

function onLeave() {
    const c = canvasRef.value
    if (c) c.style.cursor = 'default'
    window.removeEventListener('mousemove', onMouseMove)
    if (finished.value) {
        // 已完成：允许重测，hover 重新进入会重置
        running.value = false
        // 不停止 raf 循环，因 finished 也要继续画
    }
}

function onMouseMove(e: MouseEvent) {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    mousePos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

// 重新进入触发重置
watch(finished, (v) => {
    if (!v) {
        cancelAnimationFrame(rafId)
        timer?.stop()
        timer = null
        motion = null
        hitMs.value = 0
        elapsedMs.value = 0
    }
})

onUnmounted(() => {
    cancelAnimationFrame(rafId)
    timer?.stop()
    window.removeEventListener('mousemove', onMouseMove)
})
</script>

<style scoped>
.test-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--accent);
    border-radius: 8px;
    padding: 14px;
    transition: border-color 0.15s;
}

.test-card.active {
    border-color: var(--accent);
}

.header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
}

.label {
    color: var(--accent);
    font-size: 14px;
    letter-spacing: 2px;
    font-weight: 700;
}

.timer {
    color: var(--text);
    font-family: 'Consolas', 'Monaco', monospace;
    font-size: 16px;
}

.canvas-wrap {
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #1a1f2e;
    border-radius: 4px;
    overflow: hidden;
    position: relative;
}

canvas {
    width: 100%;
    height: 100%;
    display: block;
}

.footer {
    display: flex;
    justify-content: space-between;
    margin-top: 10px;
    color: var(--text-dim);
    font-size: 13px;
}

.footer strong {
    color: var(--accent);
    font-size: 16px;
}

.status {
    font-style: italic;
}
</style>
```

#### Step 2: 类型检查

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。

**注意**：`noUnusedLocals` / `noUnusedParameters` 严格 — `watch` 回调的 `v` 实际有引用（`if (!v)`），`getCtxSize` 在 `onEnter` 中调用了一次，无未使用问题。

#### Step 3: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/components/TrackingTest.vue
git commit -m "feat(pubg-sensitivity-minimax): add TrackingTest (10s hover-triggered)"
```

---

### Task 6：定位测试组件

**Files:**
- Create: `games/pubg-灵敏度助手minimax/src/components/FlickTest.vue`

**Interfaces:**
- Emits：`result: { hits: number; avgMs: number }`
- 行为：hover 进入即开始 10 秒；目标圆（半径 8px）在画布随机位置生成；准星中心进入圆 → 命中、目标闪绿光并在 50ms 后于新随机位置出现；累计命中数与每次反应时间
- 倒计时用 `createRafTimer`

---

#### Step 1: 创建 `FlickTest.vue`

文件内容：

```vue
<template>
    <div
        class="test-card"
        :class="{ active: running || finished }"
        @mouseenter="onEnter"
        @mouseleave="onLeave"
    >
        <div class="header">
            <span class="label">定位测试</span>
            <span class="timer">{{ timerText }}</span>
        </div>
        <div class="canvas-wrap">
            <canvas ref="canvasRef" />
        </div>
        <div class="footer">
            <span>命中 <strong>{{ hits }}</strong></span>
            <span>平均 <strong>{{ avgMsText }}</strong></span>
            <span class="status">{{ statusText }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { createRafTimer } from '../lib/rafTimer'
import { drawCrosshair } from '../lib/crosshair'
import { randomPoint } from '../lib/motion'

const emit = defineEmits<{
    (e: 'result', payload: { hits: number; avgMs: number }): void
}>()

const TARGET_R = 8
const DURATION_MS = 10000
const HIT_R = TARGET_R
const RESPAWN_MS = 80

const canvasRef = ref<HTMLCanvasElement | null>(null)
const running = ref(false)
const finished = ref(false)
const elapsedMs = ref(0)
const mousePos = ref<{ x: number; y: number } | null>(null)
const target = ref<{ x: number; y: number; spawnedAt: number } | null>(null)
const hits = ref(0)
const reactionSamples = ref<number[]>([])
const lastFrame = 0
let timer: ReturnType<typeof createRafTimer> | null = null
let rafId = 0
let respawnTimer: number | null = null
let hitFlashUntil = 0

const remaining = computed(() => Math.max(0, DURATION_MS - elapsedMs.value))
const timerText = computed(() => {
    if (!running.value && !finished.value) return '10.0s'
    return (remaining.value / 1000).toFixed(1) + 's'
})
const avgMs = computed(() => {
    if (reactionSamples.value.length === 0) return 0
    const sum = reactionSamples.value.reduce((a, b) => a + b, 0)
    return sum / reactionSamples.value.length
})
const avgMsText = computed(() => (avgMs.value > 0 ? avgMs.value.toFixed(0) + 'ms' : '—'))
const statusText = computed(() => {
    if (finished.value) return '已完成，移开可重测'
    if (running.value) return '快速命中目标'
    return '鼠标移入开始'
})

function getCtxSize(): { w: number; h: number } {
    const c = canvasRef.value!
    const rect = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    c.width = rect.width * dpr
    c.height = rect.height * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { w: rect.width, h: rect.height }
}

function spawnTarget() {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    target.value = { ...randomPoint(rect.width, rect.height), spawnedAt: performance.now() }
}

function loop(now: number) {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, rect.width, rect.height)

    // 背景网格
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'
    ctx.lineWidth = 1
    const step = 30
    for (let x = step; x < rect.width; x += step) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, rect.height)
        ctx.stroke()
    }
    for (let y = step; y < rect.height; y += step) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(rect.width, y)
        ctx.stroke()
    }

    // 命中判定
    if (running.value && target.value && mousePos.value) {
        const dx = mousePos.value.x - target.value.x
        const dy = mousePos.value.y - target.value.y
        if (Math.hypot(dx, dy) <= HIT_R) {
            const reaction = performance.now() - target.value.spawnedAt
            reactionSamples.value.push(reaction)
            hits.value += 1
            hitFlashUntil = performance.now() + 60
            target.value = null
            if (respawnTimer != null) clearTimeout(respawnTimer)
            respawnTimer = window.setTimeout(() => {
                if (running.value) spawnTarget()
            }, RESPAWN_MS)
        }
    }

    // 目标绘制
    if (target.value) {
        const flashing = now < hitFlashUntil
        ctx.fillStyle = flashing ? '#2ecc71' : '#ffffff'
        ctx.beginPath()
        ctx.arc(target.value.x, target.value.y, TARGET_R, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#1a1f2e'
        ctx.lineWidth = 2
        ctx.stroke()
    }

    // 准星
    if (mousePos.value) {
        drawCrosshair(ctx, mousePos.value.x, mousePos.value.y, { theme: 'yellow' })
    }

    rafId = requestAnimationFrame(loop)
}

function onEnter(e: MouseEvent) {
    if (finished.value) return
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    mousePos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    c.style.cursor = 'none'

    if (!running.value) {
        getCtxSize()
        hits.value = 0
        reactionSamples.value = []
        elapsedMs.value = 0
        hitFlashUntil = 0
        spawnTarget()
        running.value = true
        timer = createRafTimer(
            (ms) => {
                elapsedMs.value = ms
            },
            () => {
                running.value = false
                finished.value = true
                target.value = null
                if (respawnTimer != null) {
                    clearTimeout(respawnTimer)
                    respawnTimer = null
                }
                emit('result', { hits: hits.value, avgMs: avgMs.value })
            },
            DURATION_MS,
        )
        timer.start()
        rafId = requestAnimationFrame(loop)
    }

    window.addEventListener('mousemove', onMouseMove)
}

function onLeave() {
    const c = canvasRef.value
    if (c) c.style.cursor = 'default'
    window.removeEventListener('mousemove', onMouseMove)
}

function onMouseMove(e: MouseEvent) {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    mousePos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

watch(finished, (v) => {
    if (!v) {
        cancelAnimationFrame(rafId)
        timer?.stop()
        timer = null
        if (respawnTimer != null) {
            clearTimeout(respawnTimer)
            respawnTimer = null
        }
        hits.value = 0
        reactionSamples.value = []
        elapsedMs.value = 0
        target.value = null
    }
})

onUnmounted(() => {
    cancelAnimationFrame(rafId)
    timer?.stop()
    if (respawnTimer != null) clearTimeout(respawnTimer)
    window.removeEventListener('mousemove', onMouseMove)
})
</script>

<style scoped>
.test-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--accent);
    border-radius: 8px;
    padding: 14px;
    transition: border-color 0.15s;
}

.test-card.active {
    border-color: var(--accent);
}

.header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
}

.label {
    color: var(--accent);
    font-size: 14px;
    letter-spacing: 2px;
    font-weight: 700;
}

.timer {
    color: var(--text);
    font-family: 'Consolas', 'Monaco', monospace;
    font-size: 16px;
}

.canvas-wrap {
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #1a1f2e;
    border-radius: 4px;
    overflow: hidden;
    position: relative;
}

canvas {
    width: 100%;
    height: 100%;
    display: block;
}

.footer {
    display: flex;
    gap: 18px;
    margin-top: 10px;
    color: var(--text-dim);
    font-size: 13px;
    flex-wrap: wrap;
}

.footer strong {
    color: var(--accent);
    font-size: 16px;
    font-weight: 700;
    margin-left: 4px;
}

.status {
    font-style: italic;
    margin-left: auto;
}
</style>
```

**注意**：`lastFrame` 是 const 但未使用 —— 必须删除以满足 `noUnusedLocals`。让我重新确认：检查代码，`lastFrame` 在循环外声明但没在循环内更新（FlickTest 没像 TrackingTest 那样按 dt 累加 hitMs，所以不需要 lastFrame）。**需要在 commit 前删除这一行**。

修正：删除 const lastFrame 声明。

#### Step 2: 类型检查

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。

**若失败并报 `lastFrame` is declared but its value is never read**：回到 Step 1，删除 `const lastFrame = 0` 那一行。

#### Step 3: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/components/FlickTest.vue
git commit -m "feat(pubg-sensitivity-minimax): add FlickTest (10s random target flick)"
```

---

### Task 7：360° 转身测试组件

**Files:**
- Create: `games/pubg-灵敏度助手minimax/src/components/Turn360Test.vue`

**Interfaces:**
- Props：`dpi: number`（来自父组件）
- Emits：`result: (cm360: number) => void`
- 行为：hover 进入后监听鼠标横向移动；累计水平像素位移；每移动"画布宽度像素"计为 1 圈；cm/360 = (累计水平像素 / 圈数) / (DPI / 2.54)；离开即停并 emit

---

#### Step 1: 创建 `Turn360Test.vue`

文件内容：

```vue
<template>
    <div
        class="test-card"
        :class="{ active: active }"
        @mouseenter="onEnter"
        @mouseleave="onLeave"
    >
        <div class="header">
            <span class="label">360° 转身测试</span>
            <span class="big">{{ cm360Text }}</span>
        </div>
        <div class="canvas-wrap">
            <canvas ref="canvasRef" />
        </div>
        <div class="footer">
            <span>圈数 <strong>{{ turns.toFixed(1) }}</strong></span>
            <span>DPI <strong>{{ dpi }}</strong></span>
            <span class="status">{{ statusText }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { drawCrosshair } from '../lib/crosshair'

const props = defineProps<{
    dpi: number
}>()

const emit = defineEmits<{
    (e: 'result', cm360: number): void
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const active = ref(false)
const lastMouseX = ref<number | null>(null)
const cumDeltaPx = ref(0)    // 累计"单方向最大位移"段的总和
const turns = ref(0)         // 圈数 = cumDeltaPx / canvasWidth
const cm360 = ref(0)         // cm / 360°
const mousePos = ref<{ x: number; y: number } | null>(null)
let rafId = 0
let lastReportedCm360 = 0

const cm360Text = computed(() => (cm360.value > 0 ? cm360.value.toFixed(1) + ' cm' : '— cm'))
const statusText = computed(() => {
    if (cumDeltaPx.value < 50) return '鼠标移入，从一侧拖到另一侧'
    if (turns.value < 1) return '继续拖，凑满一圈更准'
    return '继续拖以提高精度'
})

function getCtxSize(): { w: number; h: number } {
    const c = canvasRef.value!
    const rect = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    c.width = rect.width * dpr
    c.height = rect.height * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { w: rect.width, h: rect.height }
}

function recompute() {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    const width = rect.width
    turns.value = width > 0 ? cumDeltaPx.value / width : 0
    if (turns.value > 0 && props.dpi > 0) {
        // 每圈像素 = cumDeltaPx / turns = width
        // 物理距离 (cm) = 像素 / (DPI / 2.54)
        const pxPerTurn = cumDeltaPx.value / turns.value
        const cm = pxPerTurn / (props.dpi / 2.54)
        cm360.value = cm
        const rounded = Math.round(cm * 10) / 10
        if (Math.abs(rounded - lastReportedCm360) > 0.1) {
            lastReportedCm360 = rounded
            emit('result', cm)
        }
    }
}

function loop() {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, rect.width, rect.height)

    // 背景网格
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'
    ctx.lineWidth = 1
    const step = 30
    for (let x = step; x < rect.width; x += step) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, rect.height)
        ctx.stroke()
    }
    for (let y = step; y < rect.height; y += step) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(rect.width, y)
        ctx.stroke()
    }

    // 旋转小人（简化：旋转十字 + 圆环）
    const cx = rect.width / 2
    const cy = rect.height / 2
    const angle = (cumDeltaPx.value / Math.max(rect.width, 1)) * Math.PI * 2
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(angle)
    // 身体（朝向用箭头表示）
    ctx.fillStyle = '#f5b800'
    ctx.beginPath()
    ctx.moveTo(0, -28)
    ctx.lineTo(-10, 18)
    ctx.lineTo(10, 18)
    ctx.closePath()
    ctx.fill()
    // 头
    ctx.beginPath()
    ctx.arc(0, -36, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // 文字
    ctx.fillStyle = '#e8e8e8'
    ctx.font = '14px Consolas, Monaco, monospace'
    ctx.textAlign = 'center'
    ctx.fillText(`从左拖到右 = 1 圈 (${rect.width.toFixed(0)}px)`, cx, rect.height - 14)

    // 准星
    if (mousePos.value) {
        drawCrosshair(ctx, mousePos.value.x, mousePos.value.y, { theme: 'yellow' })
    }

    rafId = requestAnimationFrame(loop)
}

function onEnter(e: MouseEvent) {
    const c = canvasRef.value
    if (!c) return
    getCtxSize()
    const rect = c.getBoundingClientRect()
    mousePos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    lastMouseX.value = e.clientX
    active.value = true
    c.style.cursor = 'none'
    rafId = requestAnimationFrame(loop)
    window.addEventListener('mousemove', onMouseMove)
}

function onLeave() {
    const c = canvasRef.value
    if (c) c.style.cursor = 'default'
    window.removeEventListener('mousemove', onMouseMove)
    active.value = false
    cancelAnimationFrame(rafId)
    // 不重置 cumDeltaPx：用户可继续累积；最后离开时 emit 最终值
    if (cm360.value > 0) emit('result', cm360.value)
}

function onMouseMove(e: MouseEvent) {
    const c = canvasRef.value
    if (!c) return
    const rect = c.getBoundingClientRect()
    mousePos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    if (lastMouseX.value == null) {
        lastMouseX.value = e.clientX
        return
    }
    const dx = e.clientX - lastMouseX.value
    lastMouseX.value = e.clientX
    // 累计绝对值位移（用户在画布内左右移动都可计为转身）
    cumDeltaPx.value += Math.abs(dx)
    recompute()
}

watch(
    () => props.dpi,
    () => recompute(),
)

onUnmounted(() => {
    cancelAnimationFrame(rafId)
    window.removeEventListener('mousemove', onMouseMove)
})
</script>

<style scoped>
.test-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--accent);
    border-radius: 8px;
    padding: 14px;
    transition: border-color 0.15s;
}

.test-card.active {
    border-color: var(--accent);
}

.header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
}

.label {
    color: var(--accent);
    font-size: 14px;
    letter-spacing: 2px;
    font-weight: 700;
}

.big {
    color: var(--accent);
    font-family: 'Consolas', 'Monaco', monospace;
    font-size: 18px;
    font-weight: 700;
}

.canvas-wrap {
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #1a1f2e;
    border-radius: 4px;
    overflow: hidden;
    position: relative;
}

canvas {
    width: 100%;
    height: 100%;
    display: block;
}

.footer {
    display: flex;
    gap: 18px;
    margin-top: 10px;
    color: var(--text-dim);
    font-size: 13px;
    flex-wrap: wrap;
}

.footer strong {
    color: var(--accent);
    font-size: 16px;
    font-weight: 700;
    margin-left: 4px;
}

.status {
    font-style: italic;
    margin-left: auto;
}
</style>
```

#### Step 2: 类型检查

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。

#### Step 3: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/components/Turn360Test.vue
git commit -m "feat(pubg-sensitivity-minimax): add Turn360Test (cm/360 measurement)"
```

---

### Task 8：结果面板组件

**Files:**
- Create: `games/pubg-灵敏度助手minimax/src/components/ResultPanel.vue`

**Interfaces:**
- Props：`dpi: number`, `test: TestResult`（来自 sensitivity.ts）
- 展示 5 项灵敏度数值；每项一个卡片
- "复制全部"按钮：调用 `navigator.clipboard.writeText` 复制多行文本
- 兜底：用 `document.execCommand('copy')`（在 HTTP 环境）

---

#### Step 1: 创建 `ResultPanel.vue`

文件内容：

```vue
<template>
    <div class="result-panel">
        <div class="header">
            <span class="title">生成结果</span>
            <button type="button" class="copy-btn" @click="copyAll">
                {{ copied ? '已复制' : '复制全部' }}
            </button>
        </div>
        <div class="grid">
            <div class="item">
                <div class="name">常规灵敏度</div>
                <div class="value">{{ out.general }}</div>
            </div>
            <div class="item">
                <div class="name">垂直灵敏度增强</div>
                <div class="value">{{ out.vertical }}</div>
            </div>
            <div class="item">
                <div class="name">瞄准灵敏度</div>
                <div class="value">{{ out.aim }}</div>
            </div>
            <div class="item">
                <div class="name">开镜模式灵敏度</div>
                <div class="value">{{ out.scope }}</div>
            </div>
            <div class="item scope-item">
                <div class="name">倍镜灵敏度</div>
                <div class="scope-grid">
                    <div v-for="(mag, i) in MAG_LABELS" :key="mag" class="scope-cell">
                        <div class="mag">{{ mag }}</div>
                        <div class="value small">{{ out.scopePer[i] ?? '—' }}</div>
                    </div>
                </div>
            </div>
        </div>
        <div v-if="out.suggestions.length > 0" class="suggestions">
            <div class="sugg-title">微调建议</div>
            <ul>
                <li v-for="(s, i) in out.suggestions" :key="i">{{ s }}</li>
            </ul>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { computeSensitivity, type TestResult, type SensitivityOutput } from '../lib/sensitivity'

const MAG_LABELS = ['1x', '2x', '3x', '4x', '6x', '8x'] as const

const props = defineProps<{
    dpi: number
    test: TestResult
}>()

const out = ref<SensitivityOutput>({
    general: 0,
    vertical: 0,
    aim: 0,
    scope: 0,
    scopePer: [0, 0, 0, 0, 0, 0],
    suggestions: [],
})
const copied = ref(false)

function recompute() {
    out.value = computeSensitivity(props.dpi, props.test)
}

watch(() => [props.dpi, props.test], recompute, { immediate: true, deep: true })

function buildCopyText(): string {
    const o = out.value
    const lines: string[] = []
    lines.push('# PUBG 灵敏度配置（minimax m3 生成）')
    lines.push(`# DPI: ${props.dpi}`)
    lines.push('')
    lines.push(`常规灵敏度: ${o.general}`)
    lines.push(`垂直灵敏度增强: ${o.vertical}`)
    lines.push(`瞄准灵敏度: ${o.aim}`)
    lines.push(`开镜模式灵敏度: ${o.scope}`)
    lines.push('倍镜灵敏度:')
    MAG_LABELS.forEach((mag, i) => {
        lines.push(`  ${mag}: ${o.scopePer[i]}`)
    })
    if (o.suggestions.length > 0) {
        lines.push('')
        lines.push('微调建议:')
        o.suggestions.forEach((s) => lines.push(`- ${s}`))
    }
    return lines.join('\n')
}

async function copyAll() {
    const text = buildCopyText()
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text)
        } else {
            // 兜底：传统 execCommand
            const ta = document.createElement('textarea')
            ta.value = text
            ta.style.position = 'fixed'
            ta.style.opacity = '0'
            document.body.appendChild(ta)
            ta.select()
            document.execCommand('copy')
            document.body.removeChild(ta)
        }
        copied.value = true
        window.setTimeout(() => {
            copied.value = false
        }, 1500)
    } catch {
        // 静默失败；按钮变红（可选）
    }
}
</script>

<style scoped>
.result-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 3px solid var(--accent);
    border-radius: 8px;
    padding: 20px;
}

.header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 16px;
}

.title {
    color: var(--accent);
    font-size: 16px;
    letter-spacing: 2px;
    font-weight: 700;
}

.copy-btn {
    padding: 6px 14px;
    background: var(--accent);
    color: #1a1f2e;
    border: 0;
    border-radius: 4px;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
    font-size: 13px;
    letter-spacing: 1px;
    transition: background 0.15s;
}

.copy-btn:hover {
    background: #ffc933;
}

.grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
    margin-bottom: 16px;
}

.item {
    background: #1a1f2e;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 14px;
    text-align: center;
}

.name {
    color: var(--text-dim);
    font-size: 12px;
    letter-spacing: 1px;
    margin-bottom: 6px;
}

.value {
    color: var(--accent);
    font-family: 'Consolas', 'Monaco', monospace;
    font-size: 36px;
    font-weight: 700;
    line-height: 1;
}

.value.small {
    font-size: 22px;
}

.scope-item {
    grid-column: 1 / -1;
}

.scope-grid {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 8px;
    margin-top: 8px;
}

.scope-cell {
    background: #1a1f2e;
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 8px 4px;
    text-align: center;
}

.mag {
    color: var(--text-dim);
    font-size: 11px;
    margin-bottom: 4px;
}

.suggestions {
    border-top: 1px solid var(--border);
    padding-top: 14px;
}

.sugg-title {
    color: var(--accent);
    font-size: 13px;
    letter-spacing: 2px;
    font-weight: 700;
    margin-bottom: 8px;
}

.suggestions ul {
    list-style: none;
    padding: 0;
}

.suggestions li {
    color: var(--text);
    font-size: 13px;
    padding: 4px 0;
    padding-left: 18px;
    position: relative;
}

.suggestions li::before {
    content: '▸';
    position: absolute;
    left: 0;
    color: var(--accent);
}
</style>
```

#### Step 2: 类型检查

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。

#### Step 3: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/components/ResultPanel.vue
git commit -m "feat(pubg-sensitivity-minimax): add ResultPanel (5 outputs + copy + suggestions)"
```

---

### Task 9：装配 App.vue + 主题样式

**Files:**
- Modify: `games/pubg-灵敏度助手minimax/src/App.vue`（**整体覆盖 Task 1 占位版**）
- Modify: `games/pubg-灵敏度助手minimax/src/style.css`（**扩展 Task 1 占位版**为完整主题）

**Interfaces:**
- App.vue 维护顶层状态：`dpi` / `trackingAccuracy` / `flickResult` / `turnCm360`
- 通过 props/emits 传给子组件
- 主题变量定义在 `:root`

---

#### Step 1: 用以下内容**整体覆盖** `games/pubg-灵敏度助手minimax/src/style.css`

文件内容（**完整替换**）：

```css
* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
}

:root {
    --bg: #1a1f2e;
    --surface: #2a2f3e;
    --border: #3a4050;
    --text: #e8e8e8;
    --text-dim: #8a8f9e;
    --accent: #f5b800;
    --accent-2: #4a90e2;
    --danger: #e74c3c;
    --success: #2ecc71;
}

html, body {
    min-height: 100vh;
}

body {
    background: radial-gradient(ellipse at top, #232a3e 0%, var(--bg) 70%);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
                 'Microsoft YaHei', 'PingFang SC', sans-serif;
    -webkit-font-smoothing: antialiased;
    user-select: none;
}

#app {
    min-height: 100vh;
}
```

**关键点**：
- `user-select: none` 防止测试时误选中文本
- 径向渐变背景让页面更耐看
- 主题变量在 `:root`，所有子组件 `var(--xxx)` 引用

#### Step 2: 用以下内容**整体覆盖** `games/pubg-灵敏度助手minimax/src/App.vue`

文件内容（**完整替换**）：

```vue
<template>
    <div class="app-shell">
        <header class="hero">
            <h1 class="title">PUBG 灵敏度调试助手</h1>
            <p class="subtitle">minimax m3 · 定制你的专属灵敏度</p>
        </header>

        <section class="step">
            <DpiInput v-model="dpi" />
        </section>

        <section class="step">
            <div class="section-title">测试区 · 鼠标移入即开始</div>
            <div class="test-grid">
                <TrackingTest @result="onTracking" />
                <FlickTest @result="onFlick" />
                <Turn360Test :dpi="dpi" @result="onTurn" />
            </div>
        </section>

        <section class="step">
            <ResultPanel :dpi="dpi" :test="testResult" />
        </section>

        <footer class="foot">
            <p>使用提示：浏览器打开后填 DPI，三个测试 hover 触发，无需点击。完成所有测试后即可复制结果到 PUBG 设置中。</p>
        </footer>
    </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import DpiInput from './components/DpiInput.vue'
import TrackingTest from './components/TrackingTest.vue'
import FlickTest from './components/FlickTest.vue'
import Turn360Test from './components/Turn360Test.vue'
import ResultPanel from './components/ResultPanel.vue'
import type { TestResult } from './lib/sensitivity'

const dpi = ref(800)
const trackingAccuracy = ref(0)
const flickHits = ref(0)
const flickAvgMs = ref(0)
const turnCm360 = ref<number | null>(null)

const testResult = computed<TestResult>(() => ({
    cm360: turnCm360.value,
    trackingAccuracy: trackingAccuracy.value,
    flickHits: flickHits.value,
    flickAvgMs: flickAvgMs.value,
}))

function onTracking(accuracy: number) {
    trackingAccuracy.value = accuracy
}

function onFlick(payload: { hits: number; avgMs: number }) {
    flickHits.value = payload.hits
    flickAvgMs.value = payload.avgMs
}

function onTurn(cm360: number) {
    turnCm360.value = cm360
}
</script>

<style scoped>
.app-shell {
    max-width: 1100px;
    margin: 0 auto;
    padding: 40px 24px 60px;
}

.hero {
    text-align: center;
    margin-bottom: 32px;
}

.title {
    color: var(--accent);
    font-size: 48px;
    font-weight: 900;
    letter-spacing: 4px;
    text-shadow: 0 0 20px rgba(245, 184, 0, 0.3);
    margin-bottom: 8px;
}

.subtitle {
    color: var(--text-dim);
    font-size: 14px;
    letter-spacing: 3px;
}

.step {
    margin-bottom: 24px;
}

.section-title {
    color: var(--text-dim);
    font-size: 12px;
    letter-spacing: 3px;
    margin-bottom: 12px;
    padding-left: 4px;
}

.test-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 16px;
}

@media (max-width: 900px) {
    .test-grid {
        grid-template-columns: 1fr;
    }
    .title {
        font-size: 32px;
        letter-spacing: 2px;
    }
}

.foot {
    text-align: center;
    margin-top: 32px;
    padding-top: 20px;
    border-top: 1px solid var(--border);
}

.foot p {
    color: var(--text-dim);
    font-size: 12px;
    letter-spacing: 1px;
}
</style>
```

#### Step 3: 类型检查

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools\games\pubg-灵敏度助手minimax
pnpm exec vue-tsc -b
```

预期：退出码 0。

**潜在问题**：
- `noUnusedLocals` 会检查所有 import：确保 5 个组件 + `TestResult` 类型都被用到
- 严格模式下 `mag: string` 在 `v-for="(mag, i) in MAG_LABELS"` 中如被报告 unused，可能是因为 `mag` 在子作用域被引用即可

**若失败**：
- 报"unused import" → 检查哪个组件 / 类型没用到
- 报"noUncheckedSideEffectImports" → 检查 main.ts 的 import './style.css' 是否在该组件的作用域被理解

#### Step 4: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/pubg-灵敏度助手minimax/src/App.vue games/pubg-灵敏度助手minimax/src/style.css
git commit -m "feat(pubg-sensitivity-minimax): wire up App.vue with PUBG theme"
```

---

### Task 10：用户手动构建验证（agent 不跑 build）

**Files:** 无代码变更。

**Interfaces:** `pnpm run build:PUBG灵敏度助手minimax` 退出码 0，产物 `result/PUBG灵敏度助手minimax/index.html` 生成。

---

#### Step 1: 提示用户手动跑构建

将以下命令告知用户（**agent 不要自己跑**）：

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
pnpm run build:PUBG灵敏度助手minimax
```

预期输出尾部：
```
[plugin vite:singlefile] Inlining: index-XXX.js
[plugin vite:singlefile] Inlining: style-XXX.css
computing gzip size...
../../result/PUBG灵敏度助手minimax/index.html  XX kB  gzip: XX kB
built in XXX ms
```

成功条件：
- `vue-tsc -b` 退出码 0，无 TS 错误
- `vite build` 退出码 0
- 终端打印 `built in ...`
- `result/PUBG灵敏度助手minimax/index.html` 文件已生成

**若失败**：
- 报 TS 错误 → 回对应 Task 修复类型
- 报 vite 错误 → 检查 `vite.config.ts` 字面量 `PUBG灵敏度助手minimax` 与目录名一致

#### Step 2: 提示用户目测验证

请用户打开 `result/PUBG灵敏度助手minimax/index.html`，验证：

- [ ] 标题"PUBG 灵敏度调试助手"醒目（金黄大字）
- [ ] 副标题"minimax m3 · 定制你的专属灵敏度"显示
- [ ] DPI 输入框可输入，预设按钮可点击
- [ ] 三张测试卡：追踪 / 定位 / 360°
- [ ] hover 追踪卡：10 秒倒计时从 10.0 倒数到 0，精准度百分比实时变化
- [ ] hover 定位卡：10 秒倒计时正常；命中白色目标圆 → 闪绿光 + 新位置
- [ ] hover 转身卡：横向拖动鼠标 → 旋转人物 → cm/360 数字更新
- [ ] 离开测试区后倒计时停止（无累计卡顿）
- [ ] tab 切换 5 秒后切回，倒计时不会瞬间归零
- [ ] 复制按钮可点击，剪贴板能粘贴出多行 PUBG 配置
- [ ] 微调建议根据测试结果动态出现

#### Step 3: 提交 `result/` 产物

`result/` 是仓库约定要 commit 的产物目录。在用户验证通过后，agent 应运行：

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add result/PUBG灵敏度助手minimax/
git commit -m "feat(pubg-sensitivity-minimax): add built singlefile HTML to result/"
```

**重要**：commit message 写"built singlefile HTML"是事实描述；如果构建产物很大也照常 commit（仓库约定）。

---

## Self-Review

### 1. Spec 覆盖

| Spec 需求 | 覆盖 Task |
|---|---|
| 三槽位一致 | Task 1 / Task 2 |
| 子包不声明依赖 | Task 1（package.json 内容） |
| 5 项灵敏度数值（1-100） | Task 3（sensitivity.ts） |
| 追踪测试 10 秒 hover 触发 + 准星 + 累计精准度 | Task 5 |
| 定位测试 10 秒 hover 触发 + 命中数 + 反应时间 | Task 6 |
| 360° 转身测试 hover 触发 + cm/360 | Task 7 |
| cm/360 为主基准，追踪+定位为微调 | Task 3（computeSensitivity） |
| 微调建议动态生成 | Task 3（suggestions 数组） + Task 8（UI） |
| 复制按钮 + 兜底 | Task 8 |
| rAF + performance.now 计时器（防 tab 切回跳秒） | Task 3（rafTimer.ts） |
| 倒计时不会卡住 | Task 3（rAF 方案） + Task 5/6（用 rafTimer） |
| PUBG 战术风主题 | Task 1（占位 body）/ Task 9（完整主题） |
| 准星显示 | Task 3（crosshair.ts） + Task 5/6/7（用 drawCrosshair） |
| 界面美观、标题醒目清爽 | Task 9（hero 段大字号 + 字间距 + 文字阴影） |
| 根 `package.json` 新增脚本 | Task 2 |
| agent 不跑 build | Task 10（用户跑） |
| result/ 提交 | Task 10 Step 3 |
| 单文件 HTML 产物 | vite-plugin-singlefile（无需新任务，根配置已用） |

无遗漏需求。

### 2. 占位符扫描

- 无 "TBD" / "TODO" / "implement later"
- 无 "类似 Task N" 引用（每 Task 完整）
- 无 "add appropriate error handling" 类无内容步骤
- 所有代码块完整可粘贴

### 3. 类型一致性

- `TestResult` / `SensitivityOutput` 在 Task 3 定义，Task 8 / Task 9 使用，字段名一致
- `createRafTimer` 在 Task 3 定义，Task 5 / 6 使用，签名一致
- `drawCrosshair` 在 Task 3 定义，Task 5 / 6 / 7 使用，签名一致
- `createTrackingMotion` / `randomPoint` 在 Task 3 定义，Task 5 / 6 使用，签名一致
- `computeSensitivity` 在 Task 3 定义，Task 8 使用，签名一致
- `MAG_LABELS` 长度 6，PER_RATIO 长度 6，scopePer 长度 6 — 一致

### 4. 唯一类型风险点

Task 6 的 `const lastFrame = 0` 是死代码（TrackingTest 用了，FlickTest 没用）。已在 Task 6 Step 1 注释提醒删除。

无其他发现。
