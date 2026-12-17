# 仓库指南

编辑前请阅读 [CONSTRAINTS.md](./CONSTRAINTS.md)。提交前运行 `npm run check`。

## 项目结构

My Jarvis 是基于 Electron、Vue 3 和 TypeScript 的 macOS 桌面应用。`src/main/` 管理桌面生命周期、IPC 和特权操作；`src/preload/` 暴露渲染进程 API；`src/shared/` 定义 IPC 通道与契约。Vue 页面、组件和渲染资源位于 `src/renderer/`。存储、索引、Agent 逻辑和交付功能位于 `src/core/`，单元测试与对应模块放在一起。合成评测工作区和评分说明位于 `eval/`。架构、路线图、Devlog 与 ADR 规范分别见 `docs/architecture.md`、`docs/roadmap.md` 和 `docs/README.md`。

## 开发与检查命令

使用 macOS、Node.js 22.18 或更新版本、npm 11 和 Xcode Command Line Tools。

- `npm ci` 安装锁定依赖并为 Electron 重建 `better-sqlite3`。若安装时使用了 `--ignore-scripts`，之后运行 `npm run setup:electron`。
- `npm run dev` 启动开发版应用。
- `npm run typecheck` 检查 TypeScript 和 Vue 类型。
- `npm test` 运行测试套件。
- `npm run build` 执行类型检查并构建主进程、preload 和渲染进程。
- `npm run pack:mac` 为当前架构生成 macOS `.app`。
- `npm run check` 依次运行格式、Lint、类型和测试检查。

## 编码规范

使用两空格缩进、单引号且不写分号。遵循严格 TypeScript 和 Vue `<script setup lang="ts">` 模式。Vue 组件文件名使用 PascalCase，多词 TypeScript 模块使用 kebab-case，例如 `path-guard.ts`。文件系统访问应留在主进程，并通过类型明确、范围有限的 IPC 操作暴露能力。

## 测试要求

使用 Node.js `node:test` 与 `node:assert/strict`，测试文件命名为同目录的 `*.test.ts`。需要 Electron 原生 ABI 的测试使用 `*.electron.test.ts`。工作区访问变更需覆盖授权路径、目录穿越和符号链接逃逸；Electron 启动或原生依赖变更需单独验证打包应用。夹具、截图和日志使用合成数据。

遵循 `docs/testing.md`，路线图周次到达后 R1–R7 即为强制要求。Agent 运行时、工具和模板测试使用脚本化模拟 Provider；Provider 测试使用本地 DeepSeek 假服务。测试不得访问网络或真实模型。运行时行为应比较规范化的 `task_events` 序列与快照；仅通过 `UPDATE_SNAPSHOTS=1` 更新快照，并在 PR 中说明行为变化。测试辅助代码放在 `test/support/`，测试替身仅通过构建期 `__JARVIS_TEST_BUILD__` 控制。运行时、Provider 和恢复逻辑先编写失败测试；不稳定测试应修复，不得自动重试。

## 提交与拉取请求

提交标题简洁、使用祈使语气并带类型前缀，例如 `chore: bootstrap Electron project and align roadmap`。遵循 `.github/pull_request_template.md`，说明改动内容与原因，适用时注明路线图周次并关联 issue、Devlog 或 ADR。记录实际执行的命令和结果；有助于审查时附上合成截图或评测报告。
