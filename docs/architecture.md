# 架构

> 进程如何划分、各层能做什么、代码放在哪里。架构决策的理由见 [ADR](./adr/)，测试结构见[测试策略](./testing.md)。

## 进程与分层

```
渲染进程 ──IPC──▶ preload ──IPC──▶ 主进程 ──parentPort──▶ Agent 宿主（utilityProcess）
 Vue 界面           桥接 API          窗口、对话框、safeStorage      Agent 循环、工具、模型调用
                                     IPC 来源校验、审批后写入
                                          │                              │
                                          └──────── core（业务内核）─────┘
                                                        │
                                                 SQLite（WAL）
```

| 层              | 可以引用                                    | 职责                                                                            |
| --------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| `src/shared/`   | shared、zod                                 | 领域类型、IPC 通道名、`JarvisApi` 契约、错误码。不依赖 Node 或 DOM。            |
| `src/core/`     | core、shared、Node、npm 包（electron 除外） | 业务内核：存储与迁移、Agent 运行时、工具、模型 Provider、索引、路径守卫与交付。 |
| `src/main/`     | main、core、shared、任意包                  | 应用生命周期、窗口、IPC 处理器、密钥加密、日志脱敏、Agent 宿主管理。            |
| `src/preload/`  | preload、shared、electron 桥接              | 用 `contextBridge` 暴露 `window.jarvisApi`。                                    |
| `src/renderer/` | renderer、shared、vue、pinia、zod           | 界面。组合式函数从 `task_events` 重建时间线。                           |

引用规则由 `scripts/ci/layer-imports.mjs` 在 lint 阶段强制执行。core 不依赖 Electron，因此 Eval CLI 和 Agent 宿主都直接调用同一套内核。Agent 宿主的进程选择见 [ADR-0003](./adr/0003-Agent运行时进程隔离.md)。

## 核心约束

- **事件只追加**：`task_events` 由 SQLite 触发器拒绝修改、删除和跳号；状态变更与事件追加在同一事务中完成。时间线与重启恢复都从事件重建。
- **表结构只追加迁移**：`core/storage/db.ts` 的 `migrations` 数组按顺序执行，`PRAGMA user_version` 记录版本；不修改已发布的步骤，拒绝打开更新版本写过的数据库。
- **路径不出工作区**：`core/delivery/path-guard.ts` 基于 realpath 拦截 `../` 越界与软链接逃逸。
- **批准前不写盘**：工具只产出草稿；审批后由主进程重新校验路径，用临时文件加原子重命名写入。
- **特权 IPC 校验来源**：每个处理器调用 `main/security/ipc-guard.ts` 的 `requireTrustedWindow`，并在边界校验载荷。
- **日志只记白名单字段**：生产日志经 `main/security/log-sanitizer.ts` 输出，不含密钥与文档正文。

## 检索与原文

[ADR-0004](./adr/0004-本地全文检索.md) 记录了使用 FTS5 的取舍。索引由宿主按任务所属工作区创建，检索、读取和提交模板草稿前按需同步。PDF.js 使用随包附带的解析模块。匹配结果的 `line` 字段在 PDF 中表示页码。扫描件没有可提取文字时返回原因。

时间线从事件读取当时的原文。侧栏另经 `source:locate` 请求当前文字，只传任务 ID 和已保存的引用标签。主进程验证请求来源，从草稿与成功工具记录反查位置，校验工作区路径后读取当前文件，只返回选中范围和相邻文本行。侧栏数据不会回传模型或覆盖历史事件。

## 审批与交付

[ADR-0005](./adr/0005-主进程审批与幂等交付.md) 记录审批边界。工具风险分为读取、写入和外发。宿主只分派读取类操作。生成计划或草稿只记录任务事件，写入工作区必须经主窗口的 `approval:decide`。渲染层传任务 ID、草稿事件序号与决定。主进程从已提交事件读取内容，从任务记录查工作区。

审批决定与最终状态在同一 SQLite 事务中追加。拒绝只改应用数据库。批准在工作区的 `Jarvis-Output` 下创建临时目录，写齐报告和 CSV，再重命名整个目录为任务 UUID。该保留目录不参与检索。已完成的同一审批返回相对路径。目录发布后若数据库提交失败，再次批准会核对原有文件，内容冲突时保留原状。

## 目录

`（占位）` 表示文件已创建但尚未实现，括号内为计划实现的周次。

```
src/
├── shared/
│   ├── ipc-channels.ts        IPC 通道名，唯一来源
│   ├── ipc-contracts.ts       JarvisApi：渲染进程可调用的操作
│   ├── domain-types.ts        Workspace、Task、TaskEvent 等领域类型
│   └── error-codes.ts         标准错误码
├── core/
│   ├── storage/
│   │   ├── db.ts              打开数据库、WAL、版本化迁移
│   │   ├── task-repo.ts       任务状态机与事件追加
│   │   ├── workspace-repo.ts  授权工作区
│   │   └── index-repo.ts      工作区元数据、位置及 FTS5 索引读写
│   ├── llm/
│   │   ├── provider.ts        Provider 接口
│   │   ├── deepseek.ts        SSE 流式、取消、错误分类
│   │   └── mock-provider.ts   脚本化模拟模型，测试设施 T3
│   ├── agent/
│   │   ├── runtime.ts         Agent 循环与护栏（步数、单步超时、token 预算）
│   │   ├── run-task.ts        把一次运行写成 task_events 并推进任务状态
│   │   ├── host-session.ts    宿主的一任务一会话：校验请求、驱动运行时、回报事件
│   │   ├── host-supervisor.ts 主进程侧的宿主生命周期：拉起、握手、崩溃、重启
│   │   ├── templates.ts       周报与会议跟进模板
│   │   ├── plan.ts            计划校验与工具调用顺序
│   │   ├── draft-check.ts     章节、行动项和已读取的引用校验
│   │   └── verifier.ts        校验引用位置与当前索引中的片段
│   ├── tools/                 契约（contracts.ts）、registry 与四类工具：list-files、search-docs、read-chunk、propose-draft
│   ├── indexer/               分词、MD/TXT/PDF 提取、按需增量同步
│   └── delivery/
│       ├── path-guard.ts      工作区路径守卫
│       ├── approval.ts        审批事务、草稿版本与幂等处理
│       └── writer.ts          CSV 序列化、临时目录发布和失败清理
├── main/
│   ├── index.ts               生命周期与窗口
│   ├── ipc/                   workspace、settings、consent、task、source、approval
│   ├── security/              ipc-guard、log-sanitizer、secret-store（均已实现）
│   ├── workers/               预留目录，索引写入在 Agent 宿主执行
│   ├── agent-host/
│   │   ├── entry.ts           宿主入口：打开自己的数据库连接、接 parentPort
│   │   └── launch.ts          utilityProcess.fork 薄包装（仅打包后的路径解析）
│   └── desktop/               托盘与快捷键（占位，W11 可选）
├── preload/index.ts           contextBridge 桥接
└── renderer/
    ├── api/                   window.jarvisApi 包装
    ├── composables/           可在 Node 下测试的界面状态逻辑
    ├── stores/                预留的 Pinia 状态层，时间线投影在 composables/timeline.ts
    ├── components/            时间线、引用原文、密钥设置、隐私告知、交付预览与审批
    └── views/                 页面

eval/                          评测用例与 Eval CLI，见 eval/README.md
scripts/ci/                    测试运行器、覆盖率、分层规则、AI 补丁检查、打包冒烟测试
test/support/                  测试辅助代码，网络拦截和模拟场景仅随测试包构建
docs/                          路线图、测试策略、架构、ADR、Devlog
```
