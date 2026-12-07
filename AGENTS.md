# Repository Guidelines

Read [CONSTRAINTS.md](./CONSTRAINTS.md) before editing. Run `npm run check` before submitting.

## Project Structure & Module Organization

My Jarvis is a macOS desktop app built with Electron, Vue 3, and TypeScript. `src/main/` owns the desktop lifecycle, IPC handlers, and privileged operations. `src/preload/` exposes the renderer API, and `src/shared/` defines IPC channels and contracts. Vue views, components, and renderer assets belong in `src/renderer/`. Storage, indexing, agent logic, and delivery live in `src/core/`. Unit tests sit beside their modules. Synthetic evaluation workspaces and scoring guidance live under `eval/`. Consult `docs/architecture.md` for layers and directory layout, `docs/roadmap.md` for milestone scope and `docs/README.md` for Devlog and ADR conventions.

## Build, Test, and Development Commands

Use macOS with Node.js 22.18 or newer, npm 11, and Xcode Command Line Tools.

- `npm ci` installs locked dependencies and rebuilds `better-sqlite3` for Electron. After an install with `--ignore-scripts`, run `npm run setup:electron`.
- `npm run dev` starts the Electron app in development mode.
- `npm run typecheck` checks TypeScript and Vue files with `vue-tsc`.
- `npm test` runs the configured test suite.
- `npm run build` type-checks and builds the main process, preload, and renderer.
- `npm run pack:mac` produces a local macOS `.app` for the current architecture.

## Coding Style & Naming Conventions

Use two-space indentation, single quotes, and omit trailing semicolons. Follow strict TypeScript and Vue's `<script setup lang="ts">` pattern. Use PascalCase for Vue component filenames and kebab-case for multiword TypeScript modules, such as `path-guard.ts`. Keep filesystem access in the main process and expose narrowly scoped operations through typed IPC.

## Testing Guidelines

Use Node's `node:test` and `node:assert/strict` in colocated `*.test.ts` files. Use `*.electron.test.ts` for tests requiring Electron’s native ABI. For changes to workspace access, cover authorized paths, directory traversal, and symlink escapes. Verify packaged desktop behavior separately when changing Electron startup or native dependencies. Use synthetic data in fixtures, screenshots, and logs.

Follow `docs/testing.md`; its requirements R1–R7 are mandatory once their roadmap week arrives. Drive agent runtime, tool, and template tests with the scripted mock provider (`src/core/llm/mock-provider.ts`), never a real model; test providers against the local fake DeepSeek server. Tests must not reach the network. Assert runtime behavior by comparing the normalized `task_events` sequence with its snapshot, and update snapshots only with `UPDATE_SNAPSHOTS=1`, describing the behavior change in the PR. Keep test doubles out of release builds: switch them with the build-time `__JARVIS_TEST_BUILD__` constant, not runtime environment variables. Put test-only helpers in `test/support/`. Ship the test infrastructure a feature depends on in the same week or earlier, write failing tests first for runtime, provider, and recovery work, and never add automatic retries for flaky tests—fix them.

## Commit & Pull Request Guidelines

Use concise, imperative commit subjects with a type prefix, as in `chore: bootstrap Electron project and align roadmap`. Follow `.github/pull_request_template.md`. Explain the change and its reason, identify the roadmap week when relevant, and link related issues, Devlogs, or ADRs. Record the commands and results you actually verified. Attach synthetic screenshots or Eval reports when they help demonstrate the change.
