# 修浅色背景 UI 重设计

日期：2026-07-28
项目：@open-game-tools/buckshot-roulette

## 背景

移植 demo.html 后，`src/style.css` 给全局 body 设了深紫色 `#1a1a2e`（来自 `games/buckshot-roulette/src/style.css` 的原始 reset）。但 App.vue 内所有元素（label / input / select / div）都是按 demo 浅色背景设计的，导致前景文字看不清、整体刺眼。

## 目标

仅通过修改 `src/style.css` 把 body 配色切到浅色，使移植后的游戏视觉接近 demo.html 原貌。

## 范围

### 改
- `games/buckshot-roulette/src/style.css`：body 背景色改浅灰、文字色改近黑、加全局 font-family

### 不改
- `games/buckshot-roulette/src/App.vue`：包括 `<template>`、`<script setup>`、`<style scoped>`，全部不动
- `games/buckshot-roulette/src/main.ts`
- `games/buckshot-roulette/index.html`
- `games/buckshot-roulette/demo.html`
- 其他任何文件

## 实施要点

### 1. `src/style.css` 改后内容（完整替换）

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

### 2. 关键设计点

- `background-color: #f5f5f5` 浅灰（不是纯白，避免 long read 时刺眼）
- `color: #222` 近黑文字，配合浅灰背景对比度足够
- `font-family` 系统字体栈，跨平台统一（macOS / Windows / Linux 中文都覆盖）
- `-webkit-font-smoothing: antialiased` 开启字体平滑
- `html, body { min-height: 100vh; }` 防止内容少于屏幕高时背景不铺满

### 3. 业务逻辑完全不动

App.vue 不被改动。`<template>`、`<script setup lang="ts">`、`<style scoped>` 三段全部保持现状。

### 4. 不引入新依赖

## 验收

- [ ] `pnpm run build:恶魔轮盘` 通过
- [ ] 打开 `result/恶魔轮盘/index.html`，body 背景为浅灰 `#f5f5f5`
- [ ] label / input / select 文字清晰、对比度足
- [ ] `.red::before` 红色圆、`.gray::before` 灰色圆可见
- [ ] "发射子弹的类型" 行可读
- [ ] 弹夹列表可见，每颗子弹带 select
- [ ] demo.html 未被改动（git diff demo.html 为空）

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| 浏览器默认 input 边框色与浅灰背景对比不够清晰 | 接受 demo 原貌：用户在浏览器默认 UI 下应仍可见，必要时再加 input 显式 border |
| App.vue `<style scoped>` 内原本是否有隐性背景 | diff 验证：scoped 内无 background / background-color 规则 |
| 中文在 Linux 上字体回退到默认难看字体 | font-family 包含 'PingFang SC' 与 system 兜底 |

## 不在本轮范围

- 重新设计游戏视觉（如卡片化、加入标题、动画）
- 适配深色模式（用户明确要浅色）
- 重写 demo 中所有 inline style 的子像素细节
