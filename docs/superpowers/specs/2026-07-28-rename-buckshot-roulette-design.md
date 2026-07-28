# 游戏目录重命名：games/恶魔轮盘 → games/buckshot-roulette

日期：2026-07-28
项目：open-game-tools

## 背景

`games/恶魔轮盘` 是 pnpm workspace 中的子包 `buckshot-roulette`（恶魔轮盘的官方英文名）。目录名使用中文字符在 PowerShell 等环境下存在编码异常问题（之前我们查询目录时输出乱码），影响维护体验。

## 目标

将 `games/恶魔轮盘` 目录重命名为 `games/buckshot-roulette`，消除编码问题。

## 范围（重命名 ONLY，不改动业务代码）

### 改
- `games/恶魔轮盘/` → `games/buckshot-roulette/`（仅目录名）

### 不改
- `games/buckshot-roulette/package.json`：`name` 字段已是 `@open-game-tools/buckshot-roulette`，无需修改
- `games/buckshot-roulette/vite.config.ts`：`createGameConfig('恶魔轮盘')` 字面量保留，确保输出到 `result/恶魔轮盘/`
- 根 `package.json`：`pnpm --filter @open-game-tools/buckshot-roulette dev` 已正确，无须修改
- `result/`：保持为中文目录名（用户明确要求）

## 执行步骤

1. 使用 PowerShell `[System.IO.Directory]::Move` 重命名目录（避免编码转译问题）
2. 运行 `pnpm run build:恶魔轮盘` 验证 `result/恶魔轮盘/index.html` 仍正常产出
3. （可选）运行 `pnpm run dev:恶魔轮盘` 验证 dev server 启动

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| PowerShell 中文目录转译乱码导致 Rename-Item 失败 | 改用 `[System.IO.Directory]::Move(src, dst)` .NET API |
| 该目录已被 git 跟踪过（待确认） | 若是 git 仓库需用 `git mv` 保留历史 |

## 不在本轮范围

- 把用户提供的恶魔轮盘 demo 代码移植进 `App.vue`（下一轮任务）
- 其他 games 子项目（目前只有这一个）
