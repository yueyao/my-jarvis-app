# my-jarvis-app

一个可审计的 macOS 桌面 Personal Agent。它从你授权的目录整理项目进展和会议跟进事项，生成带行号或页码引用的报告与行动清单，经你批准后才把文件保存到工作区。

这也是一个公开的学习项目：用 15 周、每周约 15 小时，通过构建这个应用学习 Agent 开发。每周的学习内容、开发任务、测试与验收见[工程路线图](./docs/roadmap.md)，进展记录在 [Devlog](./docs/devlog/)。

## 当前进展

| 阶段 | 周次 | 状态 |
| --- | --- | --- |
| 架构底座、模型接入与 Agent 运行时 | 第 1–4 周 | 第 1、2 周已完成：工程骨架、SQLite 事件存储与迁移、工作区授权、20 个评测用例；DeepSeek 接入、流式输出与取消、错误分类、密钥加密与首次发送授权 |
| 检索、审批、恢复与评测 | 第 5–8 周 | 未开始 |
| 任务型 Agent 做深与轻量发布 | 第 9–12 周 | 未开始 |
| Personal Agent 能力：记忆、定时任务、Skills 与 MCP | 第 13–15 周 | 未开始 |

目前应用可以选择并保存授权目录，重启后仍能读取；配置的 DeepSeek Key 经系统钥匙串加密保存；首次向模型发送工作区数据前按工作区征求同意。模型接入支持 SSE 流式输出、中途取消和 9 类错误分类。自动化测试 85 个。下一步是第 3 周：Agent 循环、工具与护栏。

## 计划中的功能

1. 选择一个本地工作区，用「项目周报」或「会议跟进」模板提交任务。应用检索 Markdown、TXT 和有文本层的 PDF。
2. 在时间线查看任务计划、步骤状态、工具调用和引用。点击引用可打开原文件并定位到对应行或页。
3. 运行中的任务可以暂停或取消。应用重启后恢复未完成的任务，待审批的任务回到草稿预览。
4. 预览并批准后，应用在该任务的独立输出目录中保存 `报告.md` 和 `行动清单.csv`。拒绝时不写入任何文件，重复批准不会产生副本。

## 技术方案

| 模块 | 方案 |
| --- | --- |
| 桌面端 | Electron、Vue 3、TypeScript、electron-vite。渲染进程启用上下文隔离和沙箱、禁用 Node 集成，经 preload 的强类型 IPC 与主进程通信。 |
| Agent 运行时 | 运行在独立的 utilityProcess 中。SQLite 中只追加的 `task_events` 事件流驱动时间线和重启恢复；四类工具负责列文件、检索、读取片段和提交草稿，运行时限制步数、超时和 token 预算。 |
| 模型接入 | 用户自带 DeepSeek API Key，Provider 接口支持 SSE 流式输出、中途取消和 9 类错误码。Key 经 `safeStorage` 加密保存，首次发送前按工作区征求同意。 |
| 检索与引用 | SQLite FTS5 本地增量关键词索引，保留 Markdown、TXT 的行号与 PDF 的页码。 |
| 审批与写入 | 审批后由主进程重新校验工作区路径，通过临时文件和原子重命名写入。 |
| 测试与评测 | 每个 PR 用模拟模型做确定性测试；真实模型的评测每周运行，报告达标率与稳定性。 |

详见[架构](./docs/architecture.md)和[测试策略](./docs/testing.md)。

## 隐私与数据

- 原始文件与索引只保存在本机。首次向 DeepSeek 发送数据前，界面列出将发送的字段（Prompt 与检索命中的文本片段），你确认后才会发送。
- API Key 用 Electron `safeStorage` 加密保存，macOS 上由系统钥匙串保护。配置文件和日志中不出现明文 Key。
- 诊断日志只记录任务 ID、事件类型、耗时和错误码，不含密钥与文档正文。

## 快速开始

需要 macOS、Node.js 22.18 或更新版本、npm 11 和 Xcode Command Line Tools。

```bash
npm ci
npm run dev
```

`npm ci` 会下载 Electron，并把 `better-sqlite3` 重建为 Electron 原生模块。如果用 `npm ci --ignore-scripts` 安装，随后运行 `npm run setup:electron`。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 提交前运行：格式、Lint、类型检查和全部测试 |
| `npm test` | 运行全部测试（Node 与 Electron 两种运行环境，85 个） |
| `npm run test:coverage` | 带覆盖率运行测试；之后用 `npm run check:coverage -- main` 检查改动行覆盖率 |
| `npm run build` | 类型检查并构建主进程、preload 和渲染进程 |
| `npm run pack:mac` | 打出当前架构的 `.app`，用于本地验证 |
| `npm run test:packaged` | 启动打包后的应用，验证工作区重启后仍在；截图保存在 `dist/verification/` |
| `npm run deepseek:cli` | 用本机 Key 调通一次真实 DeepSeek 工具调用往返（配置见 `.env.example`） |
| `npm run record:deepseek` | 同上，并把响应清洗后保存为回放夹具 |

开发脚本从仓库根目录的 `.env` 读取配置，复制 `.env.example` 后填写 `DEEPSEEK_API_KEY`。应用本身不读该文件：运行时的 Key 由设置界面经 `safeStorage` 加密保存。

## 文档

| 文档 | 内容 |
| --- | --- |
| [工程路线图](./docs/roadmap.md) | 15 周的学习内容、开发任务、测试与验收 |
| [测试策略](./docs/testing.md) | 测试分层、开发要求与逐周交付的测试设施 |
| [架构](./docs/architecture.md) | 进程划分、分层规则、核心约束与目录结构 |
| [工程质量约束](./CONSTRAINTS.md) | CI 强制执行的门槛与例外规则 |
| [开发指南](./AGENTS.md) | 编码风格、测试与 PR 约定，AI Worker 也遵循这份文件 |
| [Eval](./eval/README.md) | 评测用例与评分规则 |
| [文档规范](./docs/README.md) | Devlog、每周 HTML 周报与 ADR 的写法与命名 |
| [Devlog](./docs/devlog/) · [周报](./docs/reports/) · [ADR](./docs/adr/) | 每周开发日志、明细周报与架构决策记录 |

## CI 与 AI Worker

所有改动通过 PR 合入 `main`，`static` 和 `verify-pr` 两项检查都通过后才能合并：

- **`static`**（Ubuntu）：格式、Lint 与类型检查，约 20 秒。
- **`verify-pr`**（macOS）：密钥扫描、生产依赖审计、全部测试与改动行覆盖率（至少 80%）、打包，以及打包后的冒烟测试。

同一个 PR 有新推送时，尚未完成的旧运行会被取消。[桌面验收工作流](./.github/workflows/ci-holdout.yml)

**AI Worker** 用 DeepSeek 模型根据 Issue 生成补丁，补丁通过同一套验收后才会以 PR 形式发布，合并仍需人工审查。触发方式：

- 仓库所有者给打开的 Issue 加 `ai-fix` 标签；
- 在 PR 下评论 `/ai-fix 修复说明`；
- 在 Actions 页面手动运行。

每周定时运行默认关闭，由仓库变量 `AI_WORKER_SCHEDULE` 控制。启用需要安装 GitHub App，并配置变量 `APP_CLIENT_ID` 和 Secrets `APP_PRIVATE_KEY`、`DEEPSEEK_API_KEY`。[AI Worker 工作流](./.github/workflows/ai-worker.yml)

## AI 协作声明

本项目采用 AI 辅助开发。每篇 Devlog 和 ADR 都记录 AI 承担的工作、实际发生的人工审查与决策，以及未采纳的建议及原因。

## 参与

欢迎通过 [Issues](https://github.com/yueyao/my-jarvis-app/issues/new/choose) 报告问题或提出建议，或在 [Discussions](https://github.com/yueyao/my-jarvis-app/discussions) 交流。安全问题请通过[私密渠道](./SECURITY.md)报告。

## 许可证

[MIT](./LICENSE) © 2026 Bo He
