# 移植 demo.html 到 buckshot-roulette Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `demo.html` 中的恶魔轮盘 Vue 3 代码（CDN 引入）原样移植到 `games/buckshot-roulette/src/App.vue`（SFC + TS），同时通过 `pnpm run build:恶魔轮盘` 验证 TS 严格性与构建产物正确。

**Architecture:** 仅重写单文件 `src/App.vue`。将 demo 内的模板、JS（setup 函数体）原样映射到 SFC 三段（`<template>` / `<script setup lang="ts">` / `<style scoped>`）。JS 用 TS 标注必要类型以通过 strict，其他文件不动。

**Tech Stack:** Vue 3.5.x（SFC `<script setup>`）、TypeScript 5.7（strict）、Vite 6.4、vite-plugin-singlefile、pnpm workspace。

## Global Constraints

- 业务逻辑（包括 `shooting` 函数的 if 链顺序、`message` 仅在 `allNum === 0` 时赋值、`watch([redNum, grayNum])` 自动重新生成弹夹等）**完全照搬 demo.html**，不允许修改语义。
- `src/App.vue` 中**手动顺序**写 setup 变量，保持与 demo 中相同：
  ```
  redNum, grayNum
  allNum (computed)
  watch([redNum, grayNum], () => setBullets())
  bullets (ref)
  resetAll (const)
  setBullets (const)
  onMounted(() => setBullets())
  showBullets (computed)
  shootedRed, shootedGray (refs)
  shootedBulletNum (computed)
  message (ref)
  shooting (function)
  ```
- demo 末尾的 `createApp(...).mount('#app')` **必须不出现**在 `App.vue`（main.ts 已挂载）；`import { createApp }` 也**不出现**在 App.vue。
- 不要新增任何依赖。
- 不要触碰 demo.html、index.html、main.ts、style.css、vite.config.ts、tsconfig.json、package.json、node_modules。
- 写完后**必须**运行 `pnpm run build:恶魔轮盘` 才能算完成；构建失败则继续修。

---

## File Structure

| 文件 | 角色 | 本计划改动 |
|---|---|---|
| `src/App.vue` | 游戏根组件 | **改**：完整重写为承载游戏逻辑的 SFC |
| `demo.html` | 原始 demo 快照 | 不改 |
| `src/main.ts` / `src/style.css` / `index.html` / `vite.config.ts` / `tsconfig.json` / `package.json` | 配置 / 模板 | 不改 |

---

### Task 1：重写 `src/App.vue`

**Files:**
- Modify: `games/buckshot-roulette/src/App.vue`（覆盖整个文件）

**Interfaces:**
- Consumes: `demo.html` 中模板 + setup 函数体 + 内嵌 `<style>`
- Produces: 一个 SFC 文件，可被 `main.ts` 引用并被 vue-tsc 通过类型检查

---

#### Step 1: 写新的 `src/App.vue`

将 `games/buckshot-roulette/src/App.vue` 整体覆盖为以下内容（**完整文件，不省略任何字符**）：

```vue
<template>
  <div class="flex">
    <label>实弹</label>
    <input type="number" min="0" v-model.number="redNum">
  </div>
  <div class="flex">
    <label>空弹</label>
    <input type="number" min="0" v-model.number="grayNum">
  </div>
  <div class="flex button" @click="setBullets">
    如与上次子弹数量相同，点击重置子弹
  </div>

  <!-- 设置发射的子弹 -->
  <div class="flex">
    <div>发射子弹的类型</div>
    <div class="flex red shotbtn" @click="shooting('red')">
      实弹：{{redNum - shootedRed}}
    </div>
    <div class="flex gray shotbtn" @click="shooting('gray')" style="margin-top: 0;">
      空弹：{{grayNum - shootedGray}}
    </div>
  </div>

  <!-- 发射弹夹 -->
  <div class="flex flex-wrap">
    <div class="flex bullet" :class="bullet.type" v-for="(bullet,i) in showBullets" style="margin-top: 0;">
      <span>{{i+1}}</span>
      <select v-model="bullet.type">
        <option value="">
          未知
        </option>
        <option value="red">
          实弹
        </option>
        <option value="gray">
          空弹
        </option>
      </select>
    </div>
  </div>
  <div class="flex">
    {{message}}
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'

// 实弹
const redNum = ref(3)
// 空弹
const grayNum = ref(3)

// 总发射弹夹数量
const allNum = computed(() => {
  return redNum.value + grayNum.value
})

watch([redNum, grayNum], () => {
  setBullets()
})

// 所有子弹对象集合
const bullets = ref<{ type: string }[]>([])

// 重置
const resetAll = () => {
  bullets.value = []
  shootedRed.value = 0
  shootedGray.value = 0
}

// 设置子弹对象
const setBullets = () => {
  resetAll()
  for (let i = 0; i < allNum.value; i++) {
    bullets.value.push({
      type: ''
    })
  }
}

onMounted(() => {
  setBullets()
})

// 显示的子弹
const showBullets = computed(() => {
  return bullets.value.filter((_, i) => {
    return i >= shootedBulletNum.value
  })
})


// 已打出子弹数量
const shootedRed = ref(0)
const shootedGray = ref(0)

// 已发射子弹数量
const shootedBulletNum = computed(() => {
  return shootedRed.value + shootedGray.value
})

const message = ref('')
// 设置射击的子弹
const shooting = (type: string) => {
  if (allNum.value === 0) {
    message.value = '此轮结束，重新设置'
  }
  if (type === 'red' && shootedRed.value !== redNum.value) {
    shootedRed.value += 1
  }
  if (type === 'gray' && shootedGray.value !== grayNum.value) {
    shootedGray.value += 1
  }
}
</script>

<style scoped>
.flex {
  display: flex;
  align-items: center;
  gap: 10px;
}

.flex-wrap {
  display: flex;
  flex-wrap: wrap;
}

div.flex+div.flex {
  margin-top: 4px;
}

/* 实弹，空弹样式 */
div.red::before,
div.gray::before {
  content: "";
  display: inline-block;
  width: 20px;
  height: 20px;
  border-radius: 50%;
}

div.red::before {
  background-color: red;
}

div.gray::before {
  background-color: gray;
}

div.button {
  padding: 6px 10px;
  border-radius: 4px;
  background-color: rgb(0, 128, 255);
  color: white;
  display: inline-block;
  cursor: pointer;
}

div.button:hover {
  background-color: #409EFF;
}

/* 子弹 */
div.bullet {
  min-width: 2em;
  border: 1px dashed rgb(151, 151, 151);
}

div.bullet:first-child {
  border: 2px solid rgb(255, 217, 0);
}

select {
  border: 0;
}

select:focus-visible {
  outline: 0;
}

div.shotbtn {
  border: 2px solid #eebe77;
  border-radius: 10px;
  padding: 4px 10px;
  cursor: pointer;
  box-shadow: inset 0px 0px 10px 0px #eebe77;
  transition: all 0.5s;
}

div.shotbtn:hover {
  border-color: #f89898;
  box-shadow: inset 0px 0px 10px 0px #f89898;
}
</style>
```

**实现细节**
- 模板的 `<div class="flex button" @click="setBullets">` 直接搬，不读 `<style scoped>` 修饰（style scoped 不影响事件）。
- `v-model.number="redNum"` 完全照搬。
- `:class="bullet.type"` 完全照搬（当 bullet.type 为空串时该 div 没有 red/gray class，CSS `div.red::before / div.gray::before` 自然不命中，符合预期）。
- 模板中**不要**使用 `<div id="app">` 包裹层（main.ts 已选好 `#app`，App 模板就是 `#app` 内部的全部内容）。
- script 顶层顺序严格按 demo 中的声明顺序写出，避免任何顺序差异（注释保留以与 demo 对齐）。
- `bullets` 标注 `ref<{ type: string }[]>([])`；`shooting` 参数标注 `: string`。这两个是 TS strict 必需的最小标注。

#### Step 2: 类型与构建验证

运行：
```bash
cd C:\Users\user\Documents\learn\project\open-game-tools
pnpm run build:恶魔轮盘
```

预期输出（最后两段大致为）：
```
[plugin vite:singlefile] Inlining: index-XXX.js
[plugin vite:singlefile] Inlining: style-XXX.css
computing gzip size...
../../result/恶魔轮盘/index.html  XX kB  gzip: XX kB
built in XX ms
```

成功条件：
- `vue-tsc -b` 退出码 0，无 TS 错误
- `vite build` 退出码 0
- 终端打印 `built in ...`
- 退出码非 0 → 检查错误回到 Step 1 修改

#### Step 3: 验证产物

运行：
```bash
ls C:\Users\user\Documents\learn\project\open-game-tools\result\恶魔轮盘\
```

预期输出：
```
index.html
```

读取产物的开头部分验证：
```bash
head -c 500 "C:\Users\user\Documents\learn\project\open-game-tools\result\恶魔轮盘\index.html"
```

预期：看到 `<!DOCTYPE html>`、`<title>恶魔轮盘</title>`、内嵌一个 `<script type="module">` 或被 singlefile inline 后的代码（看具体 inlining 实现，可能 inline 到一个 `>` 标签下的 JS 中）。

#### Step 4: 验证 demo.html 未变

运行：
```bash
Get-FileHash -LiteralPath "C:\Users\user\Documents\learn\project\open-game-tools\games\buckshot-roulette\demo.html" -Algorithm SHA256
```

记录 SHA256。或者用 `Read` 工具重新读 demo.html，**确认内容与之前快照完全一致**（无任何修改）。

---

## Self-Review

1. **Spec coverage**:
   - "把 demo 的功能代码搬入 Vue SFC" → Task 1 ✓
   - "保留 demo.html 作为快照" → Task 1 + Step 4 ✓
   - "通过 vue-tsc + vite build" → Step 2 ✓
   - "TS strict 类型标注" → Step 1 中 `ref<{ type: string }[]>([])` + `shooting = (type: string) =>` ✓
   - "CSS 进 scoped" → Step 1 中 `<style scoped>` ✓
   - "业务逻辑完全照搬" → Step 1 中模板 + setup 函数体逐字搬运 ✓
   - "不动其他文件" → Step 1 / 4 显式约束 ✓

2. **Placeholder scan**: 无 TBD / TODO / "implement later"。

3. **Type consistency**:
   - `bullets: Ref<{ type: string }[]>`，模板中 `v-model="bullet.type"` 的 `bullet` 来源于 `v-for="(bullet,i) in showBullets"`，`showBullets` 是 `computed` 过滤 `bullets.value`，类型匹配 ✓
   - `shooting(type: string)`，模板中 `@click="shooting('red')"` / `@click="shooting('gray')"` 字符串字面量匹配 `string` ✓

无发现问题。
