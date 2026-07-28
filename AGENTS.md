# AGENTS.md

Repository-local notes for OpenCode (and other agents) working in `open-game-tools`.

## What this repo is

pnpm-workspaces monorepo of small standalone browser games. Every game is its own Vite + Vue 3 + TypeScript project that compiles to **one inlined single-file HTML** in `result/<game>/index.html`, distributed on its own.

## The naming trap (read this first)

The same game has **three identifiers** that must stay consistent:

| Slot | Where | What it is | Example |
|---|---|---|---|
| Directory | `games/<dir>/` | Chinese display name (and workspace package folder) | `games/恶魔轮盘/` |
| Package `name` | `games/<dir>/package.json` | English kebab-case filter key | `@open-game-tools/buckshot-roulette` |
| Build output basename | arg to `createGameConfig(...)` in `games/<dir>/vite.config.ts` | Chinese display name (must equal the `result/` folder) | `'恶魔轮盘'` |

- The **directory** is the physical folder under `games/`.
- The **package name** is what `pnpm --filter @open-game-tools/<name>` and the root `dev:<dir>` / `build:<dir>` scripts use. Renaming the package name **breaks the root scripts** unless you also update them.
- The **output basename** is what Vite writes into `result/`. It is hardcoded as a literal in `games/<dir>/vite.config.ts`.

When adding a game:
1. Create `games/<chinese-name>/` with `package.json` whose `name` is `@open-game-tools/<english-name>`.
2. Add a root script `build:<chinese-name>` (and `dev:` if needed) that runs `pnpm --filter @open-game-tools/<english-name> build`.
3. Add `games/<chinese-name>/vite.config.ts` that calls `createGameConfig('<chinese-name>')`.

Never rename one without checking the other two.

## Layout

```
open-game-tools/
├─ pnpm-workspace.yaml          # packages: ["games/*"]
├─ package.json                 # root scripts: dev:<dir>, build:<dir>, build:all
├─ vite.config.base.ts          # shared Vite factory: createGameConfig(name)
├─ games/<game>/
│   ├─ package.json             # name: @open-game-tools/<game>
│   ├─ vite.config.ts           # export default createGameConfig('<displayName>')
│   ├─ tsconfig.json            # strict + noUnused* (see Type notes)
│   ├─ index.html               # Vite entry, title is the Chinese display name
│   └─ src/
│       ├─ main.ts              # createApp(App).mount('#app'); imports ./style.css
│       ├─ App.vue              # the only component
│       ├─ style.css            # global reset + body theme (kept tiny)
│       └─ vite-env.d.ts
└─ result/<displayName>/index.html   # build output (gitignored)
```

## Commands

Run from the **repo root**. There is no test/lint script — `build` is the verification step.

- **Verify one game** (runs `vue-tsc -b && vite build`): `pnpm run build:恶魔轮盘`
- **Verify all games**: `pnpm run build:all`
- **Dev server for one game**: `pnpm run dev:恶魔轮盘`

The root scripts are the source of truth. Do not run `pnpm --filter ...` directly unless you are wiring a new root script — agents get this wrong because the package name and the script suffix are in different scripts.

## Type / build pipeline

Each game's `build` runs **two stages in order**:

1. `vue-tsc -b` — strict type check. `tsconfig.json` enables `strict`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`. Type errors here are the primary feedback channel; there is no separate test harness.
2. `vite build` — produces `../../result/<displayName>/index.html` (a single inlined HTML file via `vite-plugin-singlefile`).

If `vue-tsc -b` fails, fix the types before touching anything else. The build output is a single self-contained HTML file — there is no server, no router, no assets directory.

## Conventions that differ from defaults

- **No tests, no ESLint, no Prettier, no CI**. Don't suggest adding them without being asked.
- **Sub-package deps**: each game's `package.json` only declares scripts. All deps (vue, vite, typescript, vite-plugin-singlefile) live in the **root** `devDependencies`, hoisted via `shamefully-hoist=true` in `.npmrc`. Don't try to install per-game dependencies.
- **`demo.html` snapshots**: if a game has an original standalone HTML demo (e.g. `games/恶魔轮盘/demo.html`), it is preserved as a reference snapshot. Do not delete it; do not modify it.
- **Plan/spec workflow**: design specs and implementation plans under `docs/superpowers/specs/` and `docs/superpowers/plans/` are tracked in git. When you finish a task that has a plan, commit the spec/plan file alongside the code.
- **Vue version**: CDN-style Vue 3 (`vue.global.js`) is the *source form* for some games; the Vite build resolves `vue` via npm root dep (`vue@^3.5.13`). When porting a CDN demo, remove the `<script src="...vue.global.js">` line — Vue is already imported via `import { ... } from 'vue'` in `<script setup>`.

## Operational gotchas

- `result/`, `node_modules/`, `*.tsbuildinfo`, and `.superpowers/` are gitignored — never commit them.
- The git repo was initialized **without** a remote and without author config wiring; commits work because `git config --global user.name/email` is set, but pushing requires manual remote setup.
- On Windows + PowerShell, passing Chinese paths into `Rename-Item` / cmdlets often fails with "access denied" (file handle held by the IDE / language server). Workaround: copy contents into the new path then delete the old — do not waste cycles retrying `Rename-Item`.
- CRLF line endings are accepted (Vite logs a warning; it does not block). Don't introduce tooling to "fix" line endings.

## Where to look first when something is wrong

1. `package.json` (root) + `pnpm-workspace.yaml` — script + workspace truth.
2. `vite.config.base.ts` — shared build behavior; check if a game-specific `vite.config.ts` overrides anything (it does not, currently).
3. `games/<dir>/tsconfig.json` — for type errors, this is the only TS config.
4. `docs/superpowers/specs/` — most non-trivial decisions are documented here.
