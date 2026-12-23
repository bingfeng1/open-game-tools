# open-game-tools

游戏与工具的集合体。每个项目都是一个独立的 Vite + Vue 3 + TypeScript 工程，通过 `vite-plugin-singlefile` 打包为**单个自包含的 HTML 文件**，双击即可在浏览器中使用，不需要服务器或路由。

## 现有项目

| 项目 | 说明 | 产物 |
| --- | --- | --- |
| 恶魔轮盘 | 《Buckshot Roulette》弹夹记忆辅助工具：记录实弹/空弹数量、已发射子弹和剩余弹夹标记 | [result/恶魔轮盘/index.html](result/恶魔轮盘/index.html) |
| 拼图 | 上传图片/预设/粘贴截图，按比例裁成带真实咬合轮廓的拼块；简单/普通/困难/地狱四档难度（普通与困难带旋转，地狱额外随机镜像翻转）、参考底图透明度、边角块标记、独立盲拼模式、上传图片裁剪、左右独立视口、自由拖拽、右键/中键/方向键/WASD 旋转与翻转、双击拆片、移出重叠、自动整理、命名分组、小地图导航、完成卡片和多局自动暂存 | `result/拼图/index.html` |

## 开发

在仓库根目录执行（依赖统一安装在根目录）：

```bash
pnpm install
pnpm run dev:恶魔轮盘
pnpm run build:恶魔轮盘
pnpm run dev:拼图
pnpm run build:拼图
pnpm run build:all
```

- `build` = `vue-tsc -b`（严格类型检查）+ `vite build`。
- 构建产物写入 `result/<中文展示名>/index.html`，随源码一起提交。
- 没有测试、Lint、CI；由人类手动构建并验收。
- 新增项目前，先看 [AGENTS.md](AGENTS.md) 里的命名、脚本和构建约定。

## 目录

```text
games/<project>/                 # 各项目的源码，每个都是独立的 workspace 包
result/<中文展示名>/index.html    # 单文件构建产物（committed）
docs/superpowers/                # 设计 spec 与实现 plan
games/拼图/README.md              # 拼图模块地图、关键不变量与改动指南（后续开发先看）
vite.config.base.ts              # 共享的 Vite 配置工厂
```
