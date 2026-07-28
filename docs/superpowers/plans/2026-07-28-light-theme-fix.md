# 修浅色背景 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `games/buckshot-roulette/src/style.css` 的 body 背景从深紫色 `#1a1a2e` 切到浅灰 `#f5f5f5`，使整体视觉接近 demo.html 原貌。

**Architecture:** 仅修改一个全局 CSS 文件。App.vue、main.ts、index.html、demo.html 全部保持原样。业务逻辑不受影响。

**Tech Stack:** 纯 CSS（无运行时依赖），与 Vite/Vue/TypeScript 堆栈无关。

## Global Constraints

- 仅修改 `src/style.css` 一个文件。
- App.vue（包括 `<template>` / `<script setup lang="ts">` / `<style scoped>` 三段）**完全不动**。
- 不引入任何新依赖。
- 不触碰 demo.html、main.ts、index.html、vite.config.ts、tsconfig.json、package.json。
- 改完后**必须**运行 `pnpm run build:恶魔轮盘` 通过（vue-tsc 0 错 + vite build 退出码 0 + 终端出现 `built in ...`）。
- git commit 必须通过。

---

## File Structure

| 文件 | 角色 | 本计划改动 |
|---|---|---|
| `src/style.css` | 全局 reset + body 配色 | **改**：body 配色切浅色 |
| 其他文件 | — | 不动 |

---

### Task 1：修 `src/style.css` 为浅色主题

**Files:**
- Modify: `games/buckshot-roulette/src/style.css`（完整替换文件内容）

**Interfaces:**
- Consumes: 现有文件
- Produces: 浅色 body 配色，浏览器默认前景元素清晰可读

---

#### Step 1: 写新的 `src/style.css`

将 `games/buckshot-roulette/src/style.css` 整体覆盖为以下内容（**完整文件，不省略任何字符**，注意文件末尾保留单换行）：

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
    background-color: #f5f5f5;
    color: #222;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
                 'Microsoft YaHei', 'PingFang SC', sans-serif;
    -webkit-font-smoothing: antialiased;
}
```

**实现细节**
- 维持 `*` 全局 reset 不变。
- 把 `body { min-height: 100vh; background-color: #1a1a2e; }` 替换成上述新 body 块：加了 `color`、`font-family`、font-smoothing，并将 background 从 `#1a1a2e` 改为 `#f5f5f5`。
- `html, body { min-height: 100vh; }` 单独抽出，保证两个元素都至少占满视口（防止内容少时背景不铺满）。
- 文件末尾必须是单换行（POSIX 友好）。

#### Step 2: 类型与构建验证

运行：
```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
pnpm run build:恶魔轮盘
```

预期输出尾部大致为：
```
[plugin vite:singlefile] Inlining: index-XXX.js
[plugin vite:singlefile] Inlining: style-XXX.css
computing gzip size...
../../result/恶魔轮盘/index.html  XX kB  gzip: XX kB
built in XXX ms
```

成功条件：
- `vue-tsc -b` 退出码 0，无 TS 错误
- `vite build` 退出码 0
- 终端打印 `built in ...`

#### Step 3: 验证 App.vue 与 demo.html 未变

运行：
```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git status --short
git diff games/buckshot-roulette/src/App.vue
git diff games/buckshot-roulette/demo.html
```

预期：
- `git status --short` 只显示 `M src/style.css`（一个 staged 或 unstaged 改动）
- `git diff App.vue` 输出空（App.vue 未变）
- `git diff demo.html` 输出空（demo.html 未变）
- 任何 App.vue 或 demo.html 出 diff → 退回 Step 1 看是否误改

#### Step 4: 提交

```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
git add games/buckshot-roulette/src/style.css
git commit -m "fix(buckshot-roulette): switch body to light theme for legibility"
```

预期：commit hash 返回，git log 显示新 commit 在 `966b08a` (上一个 App.vue port commit) 之上。

---

## Self-Review

1. **Spec coverage**:
   - "浅色背景" → Step 1 中 `#f5f5f5` ✓
   - "App.vue 不动" → Step 3 验证 ✓
   - "build 通过" → Step 2 验证 ✓
   - "git commit 通过" → Step 4 ✓

2. **Placeholder scan**: 无 TBD/TODO。

3. **Type consistency**: 不涉及类型改动。

无发现问题。
