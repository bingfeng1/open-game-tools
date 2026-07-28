# 把 demo.html 移植到 buckshot-roulette 项目

日期：2026-07-28
项目：open-game-tools
子项目：@open-game-tools/buckshot-roulette

## 背景

`games/buckshot-roulette/demo.html` 是一个独立的 Vue 3 CDN 恶魔轮盘实现的快照（用户最初提供的代码）。当前 `src/App.vue` 仍占位（"游戏开发中..."），需要把 demo 的功能代码搬入 Vue SFC 项目，使构建产物可独立运行。

## 目标

将 `demo.html` 的 Vue 3 Options-API setup 代码 + 模板 + 内嵌样式，**行为不变**地移植到 `src/App.vue`（`<script setup lang="ts">`），构建出可独立打开的 `result/恶魔轮盘/index.html`。

## 范围

### 改
- `src/App.vue`：从占位"游戏开发中..."改写为承载游戏逻辑的 SFC

### 不改
- `src/main.ts`（已正确挂载 + 引入 style.css）
- `src/style.css`（全局 reset + 深色背景继续生效）
- `index.html`（title="恶魔轮盘"、lang="zh-CN"、`<div id="app"></div>`）
- `vite.config.ts`
- `tsconfig.json`
- `demo.html`（保留作为快照参考，不动）
- `package.json`

## 实施要点

### 1. 模板
完整搬运 demo.html 中 `<div id="app">...</div>` 内部全部 div（包括 form 配置区、两个 shotbtn、flex-wrap 弹夹列表、message 行），不修改任何 v-bind / v-on / v-for / class 绑定。

### 2. Script
将 demo 中 `setup() { ... }` 函数体的所有 const 变量照搬到 `<script setup>` 的顶层：
- 用 `import { ref, computed, watch, onMounted } from 'vue'` 取代 demo 中 `const { createApp, ref, ... } = Vue` 解构
- 为通过 TS strict 检查：
  - `const bullets = ref<{ type: string }[]>([])`
  - `const shooting = (type: string) => { ... }`
- 保持变量声明顺序与 demo 一致（解决 watch 闭包时序）
- 移除 demo 末尾的 `createApp(...).mount('#app')`（由 main.ts 负责）

### 3. Style（scoped）
将 demo `<style>...</style>` 中所有 CSS 规则原封不动迁移到 `<style scoped>`：
- `.flex` / `.flex-wrap` / `.button` / `.red` / `.gray` / `.bullet` / `.shotbtn` 等类选择器
- `div.flex + div.flex` 兄弟选择器
- `div.bullet:first-child` 伪类
- `select:focus-visible` 状态
scoped 会自动追加 `data-v-xxx` 属性，scoped 内部 div 仍命中，**不需要 `:deep()`**。

### 4. 不动业务逻辑
即使 demo 中 `shooting()` 函数在 `allNum === 0` 时仍执行后续两个 `if`，且两个 if 都不会进入（数值已满），这是 demo 原有行为，**完全照搬**。

## 验收

- [ ] `pnpm run build:恶魔轮盘` 通过，产物：`result/恶魔轮盘/index.html`
- [ ] `vue-tsc -b` 通过，零 TS 错误（strict / noUnusedLocals / noUnusedParameters）
- [ ] 打开 `result/恶魔轮盘/index.html`：
  - 看到 实弹/空弹 两个 number input，默认值各为 3
  - 看到 "如与上次子弹数量相同，点击重置子弹" 蓝色按钮
  - 看到 "发射子弹的类型" 分组的"实弹 N / 空弹 N" 两个 shotbtn
  - 看到弹夹列表（6 颗子弹），每颗可下拉切换类型
  - 看到 message 行
- [ ] demo.html 保持原文未改动

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| scoped CSS 影响 selector 命中 | 已确认 demo 选择器都基于组件内 div，全命中 |
| TS strict 报未使用参数/变量 | 显式标注类型，移除/用到的变量都到位 |
| watch 闭包访问 setBullets（先 watch 后 setBullets 定义） | setBullets 是 `const` 箭头函数，由闭包持有引用，watch 回调只在 redNum/grayNum 变化时执行（lazy），那时 setBullets 已绑定 |
| `index.html` 实际 lang 与 demo 不同 | `<html lang="zh-CN">` 维持，使用中文界面，无影响 |

## 不在本轮范围

- 拆分子弹 / 弹夹为子组件
- 视觉美化 / 适配深色背景
- 添加游戏化逻辑（多人、回合、计分等）
- 玩法的实际重构（如 popup 抽奖、定时器、自定义选项）
