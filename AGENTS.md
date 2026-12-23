# AGENTS.md

OpenCode（以及其他 agent）在 `open-game-tools` 仓库工作时所需的本地速查笔记。

## 这个仓库是什么

pnpm-workspaces monorepo，是浏览器小游戏与工具的集合体。每个项目都是独立的 Vite + Vue 3 + TypeScript 工程，编译产物是 **一个内联的单文件 HTML**，输出到 `result/<name>/index.html`，各自独立分发。

项目可以是游戏，也可以是工具；两者共用同一套工程结构、构建方式与验收约定。

## 命名陷阱（先看这条）

同一个项目存在 **三个互相耦合的标识符**，必须保持一致：

| 槽位 | 在哪 | 是什么 | 示例 |
|---|---|---|---|
| 目录名 | `games/<dir>/` | 中文展示名（也是 workspace 包目录） | `games/恶魔轮盘/` |
| Package `name` | `games/<dir>/package.json` | 英文 kebab-case filter 键 | `@open-game-tools/buckshot-roulette` |
| 构建输出 basename | `games/<dir>/vite.config.ts` 中传给 `createGameConfig(...)` 的字面量 | 中文展示名（必须等于 `result/` 子目录名） | `'恶魔轮盘'` |

- **目录** 是 `games/` 下的物理文件夹。
- **package name** 是 `pnpm --filter @open-game-tools/<name>` 以及根 `dev:<dir>` / `build:<dir>` 脚本使用的键。改 package name **会破坏根脚本**（除非同步更新它们）。
- **输出 basename** 是 Vite 写入 `result/` 时使用的字符串。它是 `games/<dir>/vite.config.ts` 里写死的字面量。

新增项目时：
1. 建 `games/<chinese-name>/`，其中 `package.json` 的 `name` 是 `@open-game-tools/<english-name>`。
2. 在根 `package.json` 添加 `build:<chinese-name>`（按需也加 `dev:<chinese-name>`），内容是 `pnpm --filter @open-game-tools/<english-name> build`。
3. 添加 `games/<chinese-name>/vite.config.ts`，调用 `createGameConfig('<chinese-name>')`。

改动任何一个槽位前，先核对另外两个。

## 目录结构

```
open-game-tools/
├─ pnpm-workspace.yaml          # packages: ["games/*"]
├─ package.json                 # 根脚本: dev:<dir>, build:<dir>, build:all
├─ vite.config.base.ts          # 共享 Vite 工厂: createGameConfig(name)
├─ games/<project>/
│   ├─ package.json             # name: @open-game-tools/<project>
│   ├─ vite.config.ts           # export default createGameConfig('<displayName>')
│   ├─ tsconfig.json            # strict + noUnused*（见 类型 / 构建 一节）
│   ├─ index.html               # Vite 入口，title 是中文展示名
│   └─ src/
│       ├─ main.ts              # createApp(App).mount('#app'); 引入 ./style.css
│       ├─ App.vue              # 唯一组件
│       ├─ style.css            # 全局 reset + body 主题（保持极简）
│       └─ vite-env.d.ts
└─ result/<displayName>/index.html   # 构建产物（committed，可独立分发的单文件 HTML）
```

## 命令

在 **仓库根目录** 运行。没有 test / lint 脚本 —— `build` 就是验证手段。

- **验证单个项目**（执行 `vue-tsc -b && vite build`）：`pnpm run build:恶魔轮盘`
- **验证全部项目**：`pnpm run build:all`
- **单个项目的 dev server**：`pnpm run dev:恶魔轮盘`

根脚本是真相之源。除非正在接入新的根脚本，**不要**直接调用 `pnpm --filter ...` —— package name 和脚本后缀在不同脚本里，agent 容易搞混。

## 类型 / 构建管线

每个项目的 `build` 按顺序执行 **两个阶段**：

1. `vue-tsc -b` —— 严格的类型检查。`tsconfig.json` 启用了 `strict`、`noUnusedLocals`、`noUnusedParameters`、`noUncheckedSideEffectImports`。这里产生的类型错误是首要反馈渠道，没有独立的测试框架。
2. `vite build` —— 产出 `../../result/<displayName>/index.html`（通过 `vite-plugin-singlefile` 打包成的单文件 HTML）。

如果 `vue-tsc -b` 失败，先修类型再动其他。构建产物是单文件自包含 HTML —— 没有服务器、没有路由、没有 assets 目录。

**agent 自己不要自动跑 `pnpm run build`**。本仓库的人类用户会手动跑构建并目测验证 —— 不要把 "build 通过" 当作 green light 而擅自确认完成。把改动写到代码里、把文件改动告知用户，由用户跑 `pnpm run build:恶魔轮盘` 并自行验收。

## 与默认不同的约定

- **Git 提交信息使用中文**：提交主题和正文都用中文语句；可以保留 `feat(scope):` 之类的类型前缀，但冒号后的描述必须是中文，除非用户明确要求使用其他语言。此规则适用于本仓库之后的所有提交，避免换会话或换电脑后忘记。
- **没有测试、ESLint、Prettier、CI**。未经要求不要主动加。
- **子包的依赖**：每个项目的 `package.json` 只声明 scripts。所有依赖（vue、vite、typescript、vite-plugin-singlefile）都在 **根** `devDependencies` 中，通过 `.npmrc` 的 `shamefully-hoist=true` 提升。**不要**给单个项目安装依赖。
- **`demo.html` 快照**：若项目有原始的独立 HTML demo（如 `games/恶魔轮盘/demo.html`），它作为参考快照保留。不要删除，不要修改。
- **Plan/spec 工作流**：`docs/superpowers/specs/` 下的设计 spec 和 `docs/superpowers/plans/` 下的实现 plan 都进 git。完成一个有 plan 的任务时，把 spec/plan 文件与代码一起 commit。
- **Vue 版本**：CDN 版 Vue 3（`vue.global.js`）是某些项目的 *源形式*；Vite 构建通过根 npm 依赖（`vue@^3.5.13`）解析 vue。移植 CDN demo 时，删除 `<script src="...vue.global.js">` 这一行 —— vue 已在 `<script setup>` 里通过 `import { ... } from 'vue'` 引入。
- **本项目不进入 `task-summary`**。不要向 `C:\Users\user\task-summary\` 下的任何文件写入、追加或保留本项目（`open-game-tools`）的记录；即使全局 OpenCode 配置里仍有旧规则，也以本仓库约定为准忽略。该目录里本项目的历史记录已清理。本仓库的人类用户**手动测试 + 手动验收**所有改动，不需要写任何 task-summary。
- **`result/` 是 commit 进 git 的产物**。`result/<name>/index.html` 是 `pnpm run build:<name>` 出的单文件 HTML，源码与产物同步入库；下游无需 node 工具链就能直接打开。**不要**手改 `result/` 下任何文件 —— 改完会被下一次 build 覆盖，意图写在源码里。

## 操作上的坑

- `node_modules/`、`*.tsbuildinfo`、`.superpowers/` 都已 gitignore —— 不要 commit 它们。
- git 仓库在初始化时 **没有配 remote**、也没有配 author；commit 能跑是因为 `git config --global user.name/email` 已设置，但 push 需要手动配 remote。
- 在 Windows + PowerShell 下，把中文路径传给 `Rename-Item` / cmdlet 经常报"拒绝访问"（文件句柄被 IDE / 语言服务器持有）。绕路：把内容复制到新路径再删除旧路径 —— 不要反复重试 `Rename-Item`。
- CRLF 行尾被接受（Vite 会打 warning，但不阻塞）。不要为"修复"行尾引入工具。

## 拼图子项目

- 拼图的长期模块地图、关键不变量（双栏世界边界、16px 相机边距、拖动生命周期、位图缓存、存档格式）和常见改动入口记录在 [games/拼图/README.md](games/拼图/README.md)。继续开发拼图前先读它，再读 `docs/superpowers/specs/2026-12-22-jigsaw-design.md` 的对应规则。

## 出错时先看哪里

1. 根 `package.json` + `pnpm-workspace.yaml` —— 脚本与 workspace 的真相。
2. `vite.config.base.ts` —— 共享构建行为；检查某项目的 `vite.config.ts` 是否覆盖（目前都没有覆盖）。
3. `games/<dir>/tsconfig.json` —— 类型错误的唯一 TS 配置。
4. `docs/superpowers/specs/` —— 大多数非平凡决策都记录在这里。
