# ADR-0001｜采用 Electron 隔离架构与 SQLite 事件日志

> 采用 Electron、Vue 3 和 TypeScript 搭建 macOS 工作台，以强类型 IPC 隔离进程，以 SQLite 持久化任务状态和事件。

| 项 | 内容 |
| --- | --- |
| 状态 | `accepted`（设计决定，工程验收待执行） |
| 日期 | 2026-11-28 |
| 决策人 | 项目维护者 |
| 产生于 | [Devlog 0001](../devlog/0001-项目启动.md) |
| 路线图 | [12 周工程路线图](../roadmap2.md)第 1 周 |
| 影响范围 | 桌面端、进程隔离、任务状态机、打包与发布 |

## 背景

工作台需要读取用户授权目录，通过模型和受控工具生成草稿，经用户批准后交付文件。界面需要展示可审计的任务时间线，应用重启后还要能恢复任务上下文。这要求文件访问集中在受控执行层，任务进展从第 1 周起持久化。

## 备选方案

| 方案 | 取舍 |
| --- | --- |
| Electron + Vue 3 + TypeScript | renderer、preload 和主进程可通过 TypeScript 对齐 IPC 类型。需要处理较大的安装包，以及 `better-sqlite3` 的原生模块重建和签名。 |
| Tauri + Vue + Rust | 安装包较小，需要引入 Rust 后端与新的桌面 IPC 约定。 |
| Web 应用 + 本地服务 | 可复用浏览器界面，需要额外部署本地服务并集成托盘、全局快捷键和系统钥匙串。 |
| 仅保存任务最终状态 | 数据结构简单，无法从已提交的历史步骤重建任务时间线和执行上下文。 |

## 决定

- 桌面工程以 electron-vite 初始化，使用 Vue 3 和 TypeScript。打包使用 electron-builder。
- 渲染进程设置 `contextIsolation: true`、`nodeIntegration: false` 和 `sandbox: true`，通过 preload 暴露的强类型 IPC 与主进程通信。主进程规范化并校验授权目录内的路径，拦截目录越界与符号链接逃逸。
- 使用 `better-sqlite3`，通过 electron-rebuild 适配 Electron 原生模块。数据库由以下四类记录组成。

| 表 | 职责 |
| --- | --- |
| `workspaces` | 保存用户授权的目录记录 |
| `tasks` | 保存独立任务 ID 与任务状态 |
| `task_events` | 按顺序追加不可变事件，记录任务状态流转 |
| `file_index` | 保存文档和位置索引 |

## 理由

强类型 IPC 让渲染层能发起的操作可在审查中核对。文件系统权限与路径校验集中在主进程，便于统一验证工作区边界。有序事件为第 4 周的任务时间线提供单一数据源，也让第 7 周的崩溃恢复能从最后提交的事件重建上下文。

## 后果

- [ ] 第 1 周验证本地构建包可启动，重启后仍能读取已保存的工作区记录，路径越界与符号链接逃逸测试全部通过。
- [ ] 第 6 周用内部测试 DMG 验证 `better-sqlite3` 原生模块的代码签名，并配置公证流程。
- [ ] 第 10 周完成 arm64 与 x64 DMG 的正式签名、公证和纯净环境验证。

## AI 协作记录

- **AI 承担** · 根据第 1 周路线整理进程边界、数据库记录及验收项。
- **人工决策** · 项目维护者采用现行路线图作为项目基准。

## 参考

- [Electron IPC 文档](https://www.electronjs.org/docs/latest/tutorial/ipc)
- [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)
