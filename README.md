# my-jarvis-app

一个可审计的 macOS 桌面 Personal Agent。它从你授权的目录整理项目进展和会议跟进事项，生成带行号或 PDF 页码引用的报告草稿与行动清单。你可以逐项核对引用，批准后再把报告和行动清单保存到工作区。

这也是一个公开的学习项目：用 15 周、每周约 15 小时，通过构建这个应用学习 Agent 开发。每周的学习内容、开发任务、测试与验收见[工程路线图](./docs/roadmap.md)，进展记录在 [Devlog](./docs/devlog/)。

## 当前进展

| 阶段 | 周次 | 状态 |
| --- | --- | --- |
| 架构底座、模型接入与 Agent 运行时 | 第 1–4 周 | 已实现独立宿主、两种任务模板、计划与草稿校验和引用回放。[查看双模板录屏](./docs/devlog/media/0004-timeline.mp4) |
| 检索、审批、恢复与评测 | 第 5–8 周 | 已实现[本地检索与引用定位](./docs/devlog/0005-本地检索与引用定位.md)、[审批与文件交付](./docs/devlog/0006-审批与文件交付.md)，支持离线评测。 |
| 任务型 Agent 做深与轻量发布 | 第 9–12 周 | 未开始 |
| Personal Agent 能力：记忆、定时任务、Skills 与 MCP | 第 13–15 周 | 未开始 |

## 核对报告和行动项

1. 选择工作区、配置 DeepSeek API Key，并确认该工作区的发送授权。选择「项目周报」或「会议跟进」，填写任务描述后提交。
2. 在时间线查看计划和执行记录。草稿中的引用必须对应本次检索或读取返回的行或页。提交草稿前再次同步索引，缺少依据或片段已变时会提示模型修正。
3. 点击报告或行动清单中的 `[notes.md:L3]` 或 `[brief.pdf:P2]`，也可以聚焦后按回车。侧栏高亮当前工作区相应的行或页，并列出当时保存的片段。文件已删除时仍可查看历史记录。

应用从本机 SQLite 任务事件中还原片段，源文件后续修改不会更新历史引用。页码对应 PDF 中从 1 起的物理页，侧栏展示提取出的文字。结论是否忠于原文仍需核对。

## 预览、批准或拒绝

在「待审批」任务中切换报告预览与 Markdown 源码，并核对行动项、负责人和截止日期。[查看合成示例](./docs/devlog/media/0006-preview.png)

- 选择「批准写入」后，主进程把当前草稿保存到工作区的 `Jarvis-Output/<任务 ID>/`，包含 `报告.md` 与带 UTF-8 BOM 的 `行动清单.csv`。重复批准返回原路径，不会覆盖你之后的编辑。
- 选择「拒绝写入」后，应用只在本机任务历史记录决定，工作区不会生成文件。
- 工作区根目录下的 `Jarvis-Output` 是保留目录，检索与索引会跳过它。请把需要检索的源资料放在其他目录。若输出与既有文件冲突，应用会停止写入。

## 计划中的功能

第 7 周计划加入暂停、取消、运行中断后的恢复和单实例保护。

## 技术方案

| 模块 | 方案 |
| --- | --- |
| 桌面端 | Electron、Vue 3、TypeScript、electron-vite。渲染进程启用上下文隔离和沙箱、禁用 Node 集成，经 preload 的强类型 IPC 与主进程通信。 |
| Agent 运行时 | 运行在独立的 utilityProcess 中。SQLite 中只追加的 `task_events` 事件流驱动时间线和重启恢复；四类工具负责列文件、检索、读取片段和提交草稿，运行时限制步数、超时和 token 预算。 |
| 模型接入 | 用户自带 DeepSeek API Key，Provider 接口支持 SSE 流式输出、中途取消和 9 类错误码。Key 经 `safeStorage` 加密保存，首次发送前按工作区征求同意。 |
| 检索与引用 | SQLite FTS5 按需增量同步工作区的前 500 个支持文件。Markdown、TXT 按行定位，PDF 按页定位。无文本层的 PDF 会提示，暂不做 OCR。 |
| 审批与写入 | 主进程核对草稿版本与工作区路径，在临时目录准备两个文件，再一次重命名发布。 |
| 测试与评测 | 用模拟模型验证两种模板、三份合成工作区及离线评分。真实模型单独手动评测，定期评测计划在第 8 周启用。 |

详见[架构](./docs/architecture.md)和[测试策略](./docs/testing.md)。

## 隐私与数据

- 原始文件与含正文的 SQLite 索引保存在本机。首次向 DeepSeek 发送数据前，界面列出将发送的字段（Prompt 与检索命中的文本片段），你确认后才会发送。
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
| `npm test` | 运行 Node 与 Electron 测试套件 |
| `npm run test:coverage` | 带覆盖率运行测试；之后用 `npm run check:coverage -- main` 检查改动行覆盖率 |
| `npm run build` | 类型检查并构建主进程、preload 和渲染进程 |
| `npm run pack:mac` | 打包发布版，检查归档中没有测试替身 |
| `npm run test:packaged` | 验证发布版的工作区持久化、宿主被强制终止后的窗口和 IPC |
| `npm run pack:test` | 构建独立的 My Jarvis Test，检查其中只含脚本化模型 |
| `npm run test:timeline` | 启动测试包，验证两种模板的任务提交、计划、工具、引用、重启回放，以及批准、拒绝与重复批准。截图保存在 `dist/verification/` |
| `node test/support/verify-history.ts` | 打包后用临时配置检查未授权提交与合成事件回放，截图见 `dist/verification/meeting-evidence.png` |
| `npm run eval -- --provider replay` | 离线运行 01、08、09，检查草稿结构与引用。见 [Eval](./eval/README.md) |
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
- **`verify-pr`**（macOS）：密钥扫描、生产依赖审计、全部测试与改动行覆盖率（至少 80%）、发布和测试包隔离检查、桌面冒烟测试及双模板时间线回放。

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
