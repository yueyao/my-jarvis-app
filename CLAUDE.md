# CLAUDE.md

This file provides guidance to AI coding assistants working with code in this repository.

My Jarvis is a macOS desktop Personal Agent (Electron + Vue 3 + TypeScript). It reads a user-authorized local workspace, has an LLM (DeepSeek, BYOK) draft a cited report and action list, and writes `报告.md` / `行动清单.csv` only after the user approves. Docs, UI strings and commit-adjacent docs are in Chinese.

Read `AGENTS.md` (style, naming, PR conventions) and `CONSTRAINTS.md` (quality gates, enforced in CI) before editing; `docs/architecture.md` describes layers and layout. Both are authoritative; this file summarizes what isn't obvious from them.

## Commands

Requires macOS, Node >= 22.18, npm 11, Xcode CLT.

```bash
npm ci                      # also downloads Electron and rebuilds better-sqlite3 for Electron's ABI
npm run setup:electron      # needed after `npm ci --ignore-scripts`
npm run dev                 # electron-vite dev
npm run check               # format:check + lint + typecheck + test — run before submitting
npm run build               # typecheck + electron-vite build → out/
npm run pack:mac            # local .app in dist/
npm run test:packaged       # launch packaged app via Playwright, verify workspace persists across restart; screenshots in dist/verification/
npm run test:coverage && npm run check:coverage -- <base-commit>   # ≥80% of changed executable lines in src/core + src/shared
npm run check:deps          # prod-dependency audit (high/critical block)
```

Tests use `node:test` with native TypeScript type-stripping (no transpiler). `scripts/ci/run-tests.mjs` splits files into two runtimes:

- `*.test.ts` → plain Node: `node --test src/core/delivery/path-guard.test.ts`
- `*.electron.test.ts` → Electron-as-Node, because `better-sqlite3` is compiled for Electron's ABI and won't load in plain Node: `ELECTRON_RUN_AS_NODE=1 npx electron --test src/core/storage/task-repo.electron.test.ts`

Any test touching SQLite must be named `*.electron.test.ts`.

`docs/testing.md` defines the test layers (L0–L7), requirements (R1–R7) and test infrastructure (T1–T11) delivered week by week; each roadmap week has a 测试 item, and a feature is done only when its tests land. Key rules: tests never hit the network or a real model (scripted mock provider / local fake DeepSeek server), runtime behavior is asserted via `task_events` snapshots (`UPDATE_SNAPSHOTS=1` to update), test doubles only enter test builds via the build-time `__JARVIS_TEST_BUILD__` flag, and real-model evals (`npm run eval`) run weekly/manually, not in PRs.

To keep privileged and UI logic testable under plain Node, put it in modules that don't import `electron` at runtime or touch the DOM: IPC sender checks in `src/main/security/` (see `ipc-guard.ts`), renderer state in `src/renderer/composables/` (Vue reactivity runs in Node). These directories are inside the changed-line coverage gate alongside `src/core` and `src/shared`. `eval/fixtures/**` is data only — never put tests there, and don't reformat fixture files (citation line numbers depend on exact bytes).

Because tests run unbundled under Node, **runtime (non-`type`) relative imports in code reachable from tests must include the `.ts` extension** (e.g. `db.ts` imports `'../../shared/domain-types.ts'`). Type-only imports and code only loaded by Vite (main/preload/renderer) can omit it.

## Architecture

Four process layers plus a pure core, with import boundaries enforced by a custom ESLint rule (`scripts/ci/layer-imports.mjs`):

| Layer | May import | Role |
| --- | --- | --- |
| `src/shared/` | shared, `zod` | Env-agnostic types, IPC channel names (`ipc-channels.ts`), the `JarvisApi` contract (`ipc-contracts.ts`), domain types. Typechecked separately with no DOM/Node libs (`tsconfig.shared.json`). |
| `src/core/` | core, shared, Node, npm (never `electron`) | Business kernel: storage, indexer, agent runtime, LLM providers, tools, delivery. Must be runnable headless so `eval/run-eval.ts` can drive it without the UI. |
| `src/main/` | main, core, shared, anything | Electron shell: lifecycle, dependency injection, `ipcMain.handle` registration, safeStorage, logging. |
| `src/preload/` | preload, shared, `electron` | `contextBridge` exposes `window.jarvisApi`; object must `satisfies JarvisApi`. Built as CJS (`index.cjs`). |
| `src/renderer/` | renderer, shared, `vue`, `pinia`, `zod` | Vue UI. Sandboxed, no Node. Pinia stores are projections of `task_events`, not a source of truth. |

Adding an IPC operation touches all layers: channel name in `shared/ipc-channels.ts` → method on `JarvisApi` in `shared/ipc-contracts.ts` → handler in `main/ipc/*.ipc.ts` → bridge in `preload/index.ts` → wrapper in `renderer/api/`. Every privileged handler must verify the sender (see `requireTrustedWindow` in `main/security/ipc-guard.ts`: sender is the main window's main frame at the expected renderer URL) and validate any payload at the boundary; tests must cover untrusted sender, bad payload and the happy path.

Key invariants:

- **Schema migrations.** `core/storage/db.ts` keeps an append-only `migrations` array; `PRAGMA user_version` records how many have run. Add a new step for any schema change — never edit a released step. Pending steps run in one transaction; a newer-than-known version is refused.
- **Event-sourced tasks.** `core/storage/db.ts` creates `task_events` as append-only (SQLite triggers reject UPDATE/DELETE and non-contiguous `sequence`). `core/storage/task-repo.ts` holds the task state machine (`transitions` map); each status change updates `tasks` and appends an event in one immediate transaction. The UI rebuilds its timeline from this stream. Interrupted-task recovery is planned for week 7. State-machine changes must test illegal transitions, rollback on event-write failure and restart recovery.
- **Workspace path safety.** `core/delivery/path-guard.ts` canonicalizes via `realpath` and rejects traversal and symlink escapes. Workspace-access changes must test authorized paths, `../` traversal and symlink escape.
- **No disk writes before approval.** The `propose_draft` tool only produces a draft; delivery (`core/delivery/writer.ts`) happens from the approval IPC, re-validates the path, writes atomically (temp file + rename) and is idempotent.
- **Logging.** Production logs go only through `main/security/log-sanitizer.ts` with whitelisted fields/error codes; never log keys or document text.

## Current state

The [15-week roadmap](docs/roadmap.md) has reached week 6. Workspace consent, the DeepSeek provider, the isolated Agent host, bounded tool loop, weekly and meeting templates, task IPC, timeline and recorded citations are implemented. Workspace tools use a local FTS5 index for Markdown and TXT lines and PDF pages. The source drawer compares selected positions with recorded excerpts. Only main can publish a reviewed proposal. Approval IPC accepts a task ID, draft sequence and decision. The reserved workspace directory `Jarvis-Output/<task UUID>/` is excluded from retrieval. See [ADR-0005](docs/adr/0005-主进程审批与幂等交付.md). Interrupted-task recovery is planned for week 7. The timeline reads committed events through Vue composables.

Run `npm run pack:mac && npm run test:packaged` for the release smoke check and `npm run pack:test && npm run test:timeline` for the three scripted desktop scenarios. Build-time provider selection is confined to the host entry. The release and test archives are checked separately. See [testing.md](docs/testing.md) for T8 and T9.

## Gate rules that commonly bite

- Prettier: 2 spaces, single quotes, no semicolons.
- Lint runs with `--max-warnings=0` and `noInlineConfig` — `eslint-disable` comments don't work. Temporary exceptions go in `scripts/ci/lint-exceptions.json` (one file + one rule, with `owner`, `reason`, future `expires` date).
- Production functions: cyclomatic complexity ≤ 10, nesting ≤ 3. No `any`, no non-null `!`, no bare `void` on promises, no `@ts-ignore`; `@ts-expect-error` only in negative type tests.
- Vue: `<script setup lang="ts">`, stable business keys for `v-for`, no `v-html`, no prop mutation.
- No `.only` tests; `skip` needs a reason. Coverage-ignore comments are lint errors.
- Use synthetic data in tests, fixtures, logs and screenshots.

## Commits, PRs, docs

Commit subjects: `type: imperative summary` (e.g. `ci: enforce repository quality gates`). PRs follow `.github/pull_request_template.md`: change + reason, roadmap week, linked Issue/Devlog/ADR, and the verification commands actually run. Devlogs (`docs/devlog/NNNN-标题.md`) and ADRs (`docs/adr/NNNN-标题.md`) each include an "AI 协作记录" section; see `docs/README.md`.
