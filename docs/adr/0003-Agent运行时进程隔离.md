# ADR-0003｜Agent 运行时运行于独立的 utilityProcess

> Agent 循环、工具执行和模型流式调用放在由主进程拉起的 Electron `utilityProcess`（Agent 宿主）中。主进程保留窗口、IPC 来源校验、密钥解密和审批后的交付写入。

| 项       | 内容                                                  |
| -------- | ----------------------------------------------------- |
| 状态     | `accepted`                                            |
| 日期     | 2026-11-30                                            |
| 决策人   | 项目维护者                                            |
| 产生于   | 第 1 周架构评审，第 3 周实现并在 [Devlog 0003](../devlog/0003-Agent循环与宿主.md) 中记录   |
| 路线图   | [工程路线图](../roadmap.md)第 3 周，影响第 4、5、7 周 |
| 影响范围 | 进程架构、IPC 与事件推送、SQLite 连接、密钥传递、打包 |

## 背景

第 3 周要实现 Agent 循环（Plan → Tool Call → Observe → Draft）和四类工具，路线图只写了「主进程或独立 Worker 线程」。`better-sqlite3` 是同步 API，PDF 解析和大段 JSON 处理会占用事件循环，放在主进程会阻塞窗口和 IPC 响应。第 7 周要求在检索中、流式生成中和待审批时强杀进程后无损恢复。取消也需要兜底：模型或工具无响应时要能强制终止。core 层禁止依赖 Electron，`eval/run-eval.ts` 需要在没有界面的情况下驱动同一套内核。

## 备选方案

### 方案 A：直接在主进程运行

- **做法：** 主进程内以 async 函数运行 Agent 循环，与窗口和 IPC 共用事件循环。
- **优点：** 实现最简单，无需额外的进程间协议；`safeStorage`、数据库连接可直接使用。
- **缺点：** 同步 SQLite 和 PDF 解析会卡住界面和 IPC。工具卡死时只能等待，无法强制终止。Agent 中的崩溃会带走整个应用。Electron 性能指南明确建议避免阻塞主进程。

### 方案 B：主进程内的 `worker_threads`

- **做法：** 主进程创建 Worker 线程运行 Agent 循环，Worker 打开自己的 SQLite 连接，通过 `postMessage` 与主进程通信。
- **优点：** 不阻塞主进程事件循环；`better-sqlite3` 官方支持在 Worker 中使用；API 与方案 C 接近，后续迁移成本低。
- **缺点：** 与主进程同属一个 OS 进程，原生模块崩溃或内存耗尽仍会导致应用退出。`worker.terminate()` 无法中断正在执行的同步原生调用。

### 方案 C：Electron `utilityProcess`（采纳）

- **做法：** 主进程通过 `utilityProcess.fork()` 拉起 Agent 宿主，通过 `MessageChannelMain` 的 MessagePort 通信。宿主入口位于 `src/main/`，只做一层薄包装，加载 `src/core/` 的运行时、工具和 Provider。
- **优点：** 独立的 OS 进程，崩溃、卡死和内存问题不影响窗口。主进程可随时 `kill()`。可以加载按 Electron ABI 编译的 `better-sqlite3`。这是 Electron 官方为高负载或不受信任工作提供的子进程方案，VS Code 的扩展宿主也采用同类隔离。
- **缺点：** 多一套消息协议；开发时需要调试两个进程；首次启动任务多一次进程拉起开销；`safeStorage`、`dialog` 等 API 只能在主进程使用，需要主进程代为处理。

### 方案 D：独立 CLI 子进程（stdio JSON-RPC）

- **做法：** 把 Agent 打包成独立 Node 程序，主进程以 `child_process` 拉起，通过 stdio 上的 JSON-RPC 通信，类似 Codex 的 `app-server` 和 MCP 服务器。
- **优点：** 隔离程度与方案 C 相当，协议可被编辑器插件等外部前端复用。
- **缺点：** 需要单独分发和签名一个 Node 运行时或二进制；本项目暂无外部前端需求，Eval 可直接导入 core。

## 决定

采用方案 C：Agent 运行时运行在由主进程管理的 `utilityProcess` 中，主进程与宿主之间使用基于 Zod schema 的消息协议。

## 理由

1. **与崩溃恢复设计一致。** 宿主独立后，取消超时、无响应和崩溃统一按「终止宿主，从 `task_events` 最后一条已提交事件恢复」处理。第 7 周的恢复路径在日常的取消和超时中就会经常执行，不必等到强杀测试才运行。
2. **隔离阻塞与崩溃。** 同步 SQLite、PDF 解析和模型流处理不占用主进程事件循环，窗口和 IPC 保持响应；宿主异常退出时主进程可以记录错误码并提示用户恢复。
3. **保持现有分层。** 宿主入口只做依赖注入和消息转发，业务逻辑留在不依赖 Electron 的 `src/core/`。Eval CLI 直接调用同一套 core，形成「同一内核、多个前端」的结构。
4. **可渐进实施。** 方案 B 与 C 的通信方式接近。如果第 3 周遇到 `utilityProcess` 打包问题，可以先用 Worker 线程交付，再迁移宿主入口，core 无需改动。

## 后果

**正面**

- 主进程只保留窗口、IPC 来源校验、密钥解密和交付写入，特权边界更小。
- 强制终止成为取消和超时的可靠兜底。
- 宿主崩溃可以通过集成测试直接模拟，而不依赖手工 kill -9。

**负面 / 代价**

- 需要定义并测试主进程与宿主之间的消息协议，包括版本、未知消息和宿主意外退出。
- 两个 SQLite 连接并发访问同一数据库，需要 WAL、`busy_timeout` 和明确的写入分工。
- electron-vite 构建要增加宿主入口，打包冒烟测试要覆盖宿主能够启动。
- 首次任务多一次进程拉起开销。可在应用就绪后预热宿主。

**职责划分**

| 职责                                       | 主进程                             | Agent 宿主                         |
| ------------------------------------------ | ---------------------------------- | ---------------------------------- |
| 窗口、对话框、托盘与快捷键                 | ✓                                  |                                    |
| 渲染进程 IPC 来源与载荷校验                | ✓                                  |                                    |
| `safeStorage` 解密 API Key                 | ✓，任务启动时通过 MessagePort 传入 | 仅在内存中持有，不写日志、不写事件 |
| Agent 循环、工具执行、模型流式调用         |                                    | ✓                                  |
| 追加 `task_events`、更新任务状态           | 审批相关的状态变更                 | 运行期间的状态与事件               |
| 审批后的交付写入                           | ✓，重新校验工作区路径后原子写入    |                                    |
| 增量索引                                   |                                    | ✓，或第 5 周视负载另开 Worker      |
| 宿主生命周期（拉起、预热、终止、异常退出） | ✓                                  |                                    |

事件推送先采用「宿主 → 主进程转发 → 渲染进程」，来源校验集中在主进程。模型的流式输出合批推送，不按每个 token 写入事件。

**实现时与草案的差异**

- 主进程与宿主之间使用 `utilityProcess` 自带的 `process.parentPort` 通道，而不是额外创建 `MessageChannelMain`。两者都是双向消息通道，自带通道少一套握手代码，且生命周期与子进程一致。
- 宿主入口由 electron-vite 的 `?modulePath` 导入打包成主进程构建中的独立 chunk（`out/main/entry-*.js`），因此不需要改动受保护的 `electron.vite.config.ts`。`better-sqlite3` 等原生依赖保持 external，由打包后的 `node_modules` 提供。
- 启动时预热宿主；异常退出只记录退出码，下一次请求重新拉起。宿主消息中的 `event` 只携带已提交事件的 `sequence`，渲染进程接入时间线的 IPC 在第 4 周完成。

**后续待办**

- [x] 第 3 周：在 `src/shared/` 用 Zod 定义宿主消息与 `task_events` 事件类型，含协议版本；主进程与宿主两侧都校验（`host-protocol.ts`、`agent-events.ts`）。
- [x] 第 3 周：实现宿主入口、electron-vite 构建入口与生命周期管理；集成测试覆盖宿主被终止后主进程保持可用、任务进入可恢复状态（`main/agent-host/`、`core/agent/host-supervisor.ts`、`test/support/crash-harness.electron.test.ts`）。
- [x] 第 3 周：两个 SQLite 连接启用 WAL 与 `busy_timeout`，测试并发写入不报 `SQLITE_BUSY`（`core/storage/concurrency.electron.test.ts`）。
- [x] 第 3 周：补全 Agent 状态机与工具调用护栏（步数、单步超时、Token 预算），状态改为 `accepted`（`core/agent/runtime.ts`）。
- [x] 第 3 周：`npm run test:packaged` 验证打包后的应用能拉起宿主，并在 `SIGKILL` 宿主后保持窗口与 IPC 可用。
- [ ] 第 7 周：在检索中、流式生成中和待审批时终止宿主与整个应用，验证恢复。

## AI 协作记录

- **AI 承担** · 梳理 Electron 应用中 Agent 运行时的常见进程布局，对比四种方案并起草本 ADR。业内做法基于既有知识整理，起草时未联网逐项核实。
- **人工审查与决策** · 项目维护者要求按模板起草本 ADR。第 3 周 [PR #11](https://github.com/yueyao/my-jarvis-app/pull/11) 已合并，独立宿主方案随实现采纳。
- **未采纳的建议** · 暂无。

## 参考

- [Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [Electron MessageChannelMain](https://www.electronjs.org/docs/latest/api/message-channel-main)
- [Electron 性能指南：避免阻塞主进程](https://www.electronjs.org/docs/latest/tutorial/performance)
- [Migrating VS Code to Process Sandboxing](https://code.visualstudio.com/blogs/2022/11/28/vscode-sandbox)
- [better-sqlite3：Worker 线程用法](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/threads.md)
- [OpenAI Codex（app-server）](https://github.com/openai/codex)
