# my-jarvis-app

my-jarvis-app 是一个面向 macOS 的桌面 Personal Agent。它从你授权的目录整理项目进展和会议跟进事项，生成带来源的报告与行动清单。批准后，应用才会把交付物保存到工作区。

项目已完成第 1、2 周。本地桌面应用可以保存并在重启后读取已授权目录；SQLite 保存工作区，并为任务状态、事件、文档位置和发送授权提供存储。DeepSeek API Key 经 Electron `safeStorage` 加密保存，首次向模型发送工作区数据前按工作区征求同意。模型接入已实现 SSE 流式输出、中途取消和 9 类错误分类。仓库包含 20 个固定评测用例与 85 个自动化测试。

## 首发范围

1. 选择一个本地工作区，使用「项目周报」或「会议跟进」模板提交任务。应用检索 Markdown、TXT 和有文本层的 PDF。
2. 在时间线查看任务计划、步骤状态、工具调用摘要和引用。点击引用可打开原文件并定位到对应行或页。
3. 运行中的任务可以暂停或取消。应用重启后可恢复未完成的任务，待审批的任务会回到草稿预览。
4. 预览并批准后，应用在该任务的独立输出目录中保存 `报告.md` 和 `行动清单.csv`。拒绝时交付目录无写入，重复批准返回原有交付路径。

## 技术方案

| 模块 | 首发计划 |
| --- | --- |
| 桌面端 | Electron、Vue 3、TypeScript、electron-vite。渲染进程启用上下文隔离和沙箱，禁用 Node 集成，经 preload 提供的强类型 IPC 与主进程通信。 |
| 任务运行时 | 以 SQLite `task_events` 的不可变、有序事件流驱动时间线和重启恢复。四类工具负责列文件、检索、读取片段和提交草稿，运行时设步数、超时和 Token 预算。 |
| 模型接入 | 用户自带 DeepSeek API Key，Provider 接口支持 SSE 流式输出、中途取消和错误分类。 |
| 检索与引用 | SQLite FTS5 做本地增量关键词索引，保留 Markdown、TXT 的行号及 PDF 的页码。 |
| 审批与写入 | 主进程在审批后重新校验任务对应的工作区路径，通过临时文件和原子重命名写入交付物。 |
| 自动化评测 | 20 个固定虚构工作区用例。独立于 Electron UI 的 Eval CLI 批量检查输出结构、CSV 和引用位置，并生成报告。 |

## 隐私与数据

- 原始文件与索引留在本机。首次发送前，界面列出将发给 DeepSeek 的字段，包括 Prompt 和检索命中的文本片段。用户确认后，本地记录授权状态。
- DeepSeek API Key 使用 Electron `safeStorage` 加密。本机保存密文，macOS 的加密依赖系统钥匙串。配置文件和日志中禁止写入明文 Key。
- 诊断日志仅记录任务 ID、事件类型、耗时和错误码。导出的诊断包将扫描验证密钥及文档正文是否已排除。

## 文档

- [工程路线图](./docs/roadmap.md)
- [测试策略](./docs/testing.md)
- [工程目录草案](./arch.txt)
- [公开开发文档规范](./docs/README.md)
- [开发日志](./docs/devlog/) · [架构决策记录](./docs/adr/) · [每周明细周报](./docs/reports/)

## 快速开始

在 macOS 上使用 Node.js 22.18 或更新的受支持 LTS、npm 11 和 Xcode Command Line Tools。

```bash
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm test` | 验证授权路径、SQLite 任务与索引表、Provider 契约、密钥与授权、评测夹具和引用位置（85 个测试） |
| `npm run typecheck` | 检查 TypeScript 和 Vue 类型 |
| `npm run build` | 构建主进程、preload 和渲染进程 |
| `npm run pack:mac` | 生成当前架构用于本地验证的 macOS `.app` |
| `npm run test:packaged` | 启动刚打包的应用，验证添加目录后重启仍可读取，并将截图保存在 `dist/verification/` |
| `npm run deepseek:cli` | 用本机 Key 调通一次真实 DeepSeek 工具调用往返（需 `.env`） |
| `npm run record:deepseek` | 同上，并把响应清洗后保存为回放夹具 |

`npm ci` 会下载 Electron，并将 `better-sqlite3` 重建为 Electron 原生模块。使用 `npm ci --ignore-scripts` 安装时，随后运行 `npm run setup:electron` 完成相同的 Electron 初始化。

开发脚本从仓库根目录的 `.env` 读取配置，复制 `.env.example` 后填写 `DEEPSEEK_API_KEY`。应用本身不读该文件：运行时的 Key 由设置界面经 `safeStorage` 加密保存。

Agent 执行、全文索引、审批交付和自动化 Eval 按路线图分周实现。签名公证与双架构 DMG 不在当前 15 周计划内。

## GitHub Actions

提交前运行 `npm run check`。PR 还会检查核心改动行覆盖率（至少 80%）、密钥及生产依赖漏洞。[工程质量约束](./CONSTRAINTS.md)

面向 `main` 的 PR、推送到 `main` 的提交和手动运行都会触发 `static` 和 `verify-pr`。`static` 在 Ubuntu 上检查格式、Lint 和类型，以便尽快反馈。同一 PR 的新推送会取消尚未完成的旧运行。`verify-pr` 的 macOS runner 使用 Node 24 和 npm 11 执行 `npm ci`、`npm test`、`npm run pack:mac`，随后从临时用户配置启动打包后的应用，验证工作区授权与重启恢复。Actions 运行摘要列出每步结果，桌面截图保留 7 天。[桌面验收工作流](./.github/workflows/ci-holdout.yml)

AI Worker 在补丁通过同一套验收后创建或更新 PR。工作流合入默认分支后，可按以下方式启用。

1. 将 GitHub App 安装到本仓库，授予 **Contents** 和 **Pull requests** 读写权限。在仓库 **Settings → Secrets and variables → Actions** 添加变量 `APP_CLIENT_ID`，以及 Secrets `APP_PRIVATE_KEY` 和 `DEEPSEEK_API_KEY`。Worker 使用该 DeepSeek Key 处理任务描述和相关仓库代码。
2. 创建 `ai-fix` 标签。仓库所有者为打开的 Issue 添加此标签可创建修复 PR，在同仓库、目标为默认分支的打开 PR 下评论 `/ai-fix 修复说明` 可更新该 PR。结果和运行链接会回写到原 Issue 或 PR。
3. 在 **Actions → AI Worker → Run workflow** 选择默认分支并填写任务，也可手动启动。另将仓库变量 `AI_WORKER_SCHEDULE` 设为 `true` 后，每周一北京时间 11:00 会检查一个小缺陷。该开关默认关闭，计划在第 3 周核心模块落地后再启用。没有改动时，运行记录会说明结果。[AI Worker 工作流](./.github/workflows/ai-worker.yml)

## AI 协作声明

每篇 Devlog 和 ADR 都记录 AI 承担的工作、实际发生的人工审查与决策，以及未采纳的建议及原因。

## 参与

欢迎通过 [Issues](https://github.com/yueyao/my-jarvis-app/issues/new/choose) 报告问题或提出功能建议，也可以在 [Discussions](https://github.com/yueyao/my-jarvis-app/discussions) 交流使用场景和开发进展。安全问题请通过[私密渠道](./SECURITY.md)报告。贡献指南与 `good first issue` 将在路线图完成后视需要补充。

本地开发命令和 PR 约定见 [Repository Guidelines](./AGENTS.md)。

## 许可证

[MIT](./LICENSE) © 2026 Bo He
