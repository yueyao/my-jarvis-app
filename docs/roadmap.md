# 工程路线图

> 用 15 周、每周约 15 小时，通过构建一个可审计的 macOS Personal Agent 学习 Agent 开发。前 12 周把任务型 Agent 做扎实，后 3 周加入记忆、主动触发和工具生态。

## 节奏与原则

- **每周 15 小时**：3 小时学（阅读与小实验）、9 小时做（开发，含测试设施）、3 小时测（运行测试与评测、复盘）。
- **每周五项**：学什么、读什么、做什么、测试、验收。测试设施和功能同等重要，按[测试策略](./testing.md)第 4 节逐周交付；功能只有在对应层的测试合入后才算完成。
- **公开产出**：每周一篇 Devlog，含「本周学到的概念」与 AI 协作记录。ADR 只在真正的架构决策时写，预计出现在第 3、5、6、8 周。
- **工程基建冻结**：CI 质量门禁与 AI Worker 不再扩展，只处理安全问题。测试设施属于产品开发，不受此限制。
- **不在 15 周内**：Developer ID 签名与公证、双架构 DMG、纯净环境验证、试用者内测、官网与介绍页、贡献指南。15 周后视需要安排。

**学习资料**
- s01–s12：[learn-claude-code](https://github.com/shareAI-lab/learn-claude-code/tree/main/docs/zh) 第 1–12 课
- H 第 N 讲、H 项目 N：[learn-harness-engineering](https://github.com/walkinglabs/learn-harness-engineering) 的[讲义](https://github.com/walkinglabs/learn-harness-engineering/tree/main/docs/en/lectures)与[项目](https://github.com/walkinglabs/learn-harness-engineering/tree/main/docs/en/projects)
- 外部文档见文末「参考资料」

测试相关的编号：L0–L7 为测试分层，R1–R7 为开发要求，T1–T11 为测试设施，定义见[测试策略](./testing.md)。

---

## 第一阶段：架构底座、模型接入与 Agent 运行时（第 1–4 周）

### 第 1 周 · 工程骨架、事件溯源存储与评测基线（已完成）

- **做了什么**：
  - electron-vite 工程，渲染进程开启上下文隔离、沙箱，并禁用 Node 集成；强类型 IPC；
  - SQLite 事件存储与版本化迁移；
  - 工作区路径守卫；
  - 20 个虚构评测用例。
- **测试**：L0–L2 与工作区端到端冒烟测试；CI 分为 `static` 与 `verify-pr`。
- **产出**：[ADR-0001](./adr/0001-采用Electron技术栈.md)、[ADR-0003（提议）](./adr/0003-Agent运行时进程隔离.md)、Devlog 0001。

### 第 2 周 · 模型接入、流式与密钥（已完成）

- **学**：消息结构、工具调用协议、流式输出与取消、上下文缓存、错误分类。
- **读**：DeepSeek API、Tool Calls、上下文缓存；s01。
- **做**：
  1. 先用 TypeScript CLI 调通 DeepSeek，完成一次工具调用往返，再接入应用。
  2. 实现 Provider 接口与 DeepSeek 实现：SSE 流式解析、`AbortController` 取消，401、429、断网、超时的错误分类。
  3. 用 Electron `safeStorage` 加密保存 API Key，配置文件与日志中不出现明文。
  4. 首次发送告知：列出将发送给 DeepSeek 的字段，用户确认后记录授权状态（第一个新增迁移）。
- **测试**：
  - T1 网络拦截（R4）；
  - T2 本机模拟 DeepSeek 与录制夹具；
  - L3 Provider 契约测试，覆盖各错误场景与中途取消；
  - L1 SSE 解析单元测试；
  - T7 数据库版本夹具；
  - `test/` 目录加入类型检查与 lint。
- **验收**：
  - 错误密钥、限流、断网、超时、流式中途取消都有确定的状态反馈，并且都由 L3 测试覆盖；
  - 测试中访问外网会失败；
  - 系统钥匙串中可验证加密存储生效。
- **产出**：按实际结果更新 ADR-0002，Devlog。

### 第 3 周 · Agent 循环、工具与护栏

- **学**：Agent 循环、工具设计、运行时护栏、进程隔离。
- **读**：s01、s02、s03；Building Effective Agents；H 第 2 讲。
- **做**：
  1. 按 ADR-0003 在 utilityProcess 中实现 Agent 宿主，循环为计划 → 工具调用 → 观察 → 草稿。
  2. 用 Zod 实现四类受控工具：`list_files`、`search_docs`、`read_chunk`、`propose_artifacts`。`propose_artifacts` 只提交草稿，不写盘。
  3. 锁定 `search_docs` 与 `read_chunk` 的契约：入参、出参与引用结构（相对路径、行或页、起止位置）。首版只支持 MD/TXT，按行读取并做子串匹配；PDF 返回结构化的「暂不支持」结果。第 5 周只替换实现，不改契约。
  4. 护栏：单任务最大步数、单步超时、总 token 预算。
  5. 在 `src/shared/` 用 Zod 定义事件与宿主消息的结构。
- **测试**（R1、R2、R6 生效）：
  - T3 脚本化模拟模型，先于运行时实现；
  - T4 事件快照；
  - T5 工作区夹具；
  - T6 崩溃注入基础版；
  - L4 运行时测试覆盖多轮工具调用、非法参数、死循环触发步数上限、单步超时（使用 `mock.timers`）、超出 token 预算；
  - 用评测夹具做工具契约测试，核对 MD/TXT 引用行号。
- **验收**：
  - 所有状态流转实时写入 `task_events`，并由事件快照锁定；
  - 强制终止宿主后主进程与界面保持可用；
  - L4 测试 100% 通过。
- **产出**：ADR-0003 补全状态机与护栏，状态改为 accepted；Devlog。

### 第 4 周 · 计划、模板与可审计时间线

- **学**：结构化输出、计划校验、提示词与工具描述的设计。
- **读**：JSON Output；Effective Context Engineering（系统提示与工具设计部分）；s03。
- **做**：
  1. 「项目周报」与「会议跟进」两套模板的提示词与结构约束，关键结论必须带 `[文件名:L行号]` 或 `[文件名:P页码]` 引用。
  2. 校验模型返回的计划结构。
  3. Vue 时间线界面：任务计划、步骤状态、工具入参与出参摘要、引用列表，完全由 `task_events` 驱动。
- **测试**（R5 生效）：
  - T8 测试构建与发布构建检查；
  - T9 端到端「提交任务并显示时间线」场景；
  - 时间线投影写成纯函数（事件 → 界面数据）并做 L1 测试；
  - 计划结构校验测试；
  - 提示词快照。
- **验收**：
  - 真实 DeepSeek 在 MD/TXT 用例（01、09）跑通两个模板；
  - 重启后历史时间线完整还原；
  - 发布构建中没有测试替身；
  - 记录提示词迭代过程。
- **产出**：Devlog（附端到端录屏与提示词迭代记录）。

## 第二阶段：检索、审批、恢复与评测（第 5–8 周）

### 第 5 周 · 本地检索、引用与上下文预算

- **学**：文档切分、关键词检索、引用定位、上下文预算与长文档。
- **读**：Effective Context Engineering；s06；H 项目 4、项目 5；SQLite FTS5。
- **做**：
  1. 提取器：MD/TXT 按行、PDF 按页（pdfjs-dist），识别无文本层的扫描件。
  2. SQLite FTS5 关键词索引，内置中英文双字与单字预处理分词；按 mtime 与内容哈希增量更新。
  3. 把 `search_docs` 与 `read_chunk` 的实现替换为索引检索并加入 PDF 页码，契约不变。
  4. 引用点击定位：在侧栏打开原文件并定位到对应行或页。
  5. **上下文预算实验**：比较片段长度与条数对引用准确率和 token 用量的影响。
- **测试**：
  - L2 增量索引测试，覆盖文件增、改、删；
  - PDF 页码夹具；
  - 引用校验器（反查索引，确认行号或页码真实存在）；
  - T9 端到端「点击引用定位」场景；
  - T10 Eval CLI 最小版，用于实验。
- **验收**：
  - 增删改工作区文件后索引自动同步；
  - 任意引用都能准确跳转；
  - 第 3、4 周的测试不修改即通过；
  - 用例 08（PDF）跑通模板；
  - 实验结果写入 Devlog。
- **产出**：ADR-0004（为何选择 FTS5 关键词检索而非向量检索），Devlog。

### 第 6 周 · 人在回路、风险分级与幂等交付

- **学**：人在回路、工具风险分级、幂等与原子写入。
- **读**：OWASP LLM06 Excessive Agency；Node.js 文件系统文档。
- **做**：
  1. 交付物预览：`报告.md` 的渲染与源码双视图，`行动清单.csv` 表格视图。
  2. 审批与写入：
     - 拒绝时状态置为 REJECTED，磁盘零写入；
     - 批准时主进程重新校验任务对应的工作区路径，在独立输出目录中用「临时文件 + 原子重命名」写入，CSV 带 UTF-8 BOM；
     - 重复批准直接返回已有路径。
  3. 工具注册表为每个工具标注风险等级（读取、写入、外发），写入与外发类必须经过审批。
- **测试**：
  - 写入层通过注入的文件系统适配器，在临时文件写入与重命名之间注入失败；
  - 重复批准的幂等测试；
  - 写入路径校验（目标尚不存在时校验父目录）；
  - T9 端到端「批准、拒绝、重复批准」场景。
- **验收**：拒绝无写入，连续点击批准不产生副本；写入中途失败后不留下半个文件；每个工具都有风险等级。
- **产出**：ADR-0005（主进程写入边界与幂等交付设计），Devlog。

### 第 7 周 · 持久执行与崩溃恢复

- **学**：检查点、持久执行、恢复语义、单实例。
- **读**：s07；H 第 5 讲、项目 3；SQLite 事务文档。
- **做**：
  1. 运行中任务的暂停与取消，在当前工具调用结束后安全挂起；流式生成中暂停视为取消该步，恢复时重新调用。
  2. 启动恢复调度：扫描未终结的任务，从最后一条已提交事件重建上下文。
  3. 崩溃前处于待审批的任务，重启后回到草稿预览。
  4. 单实例锁。
- **测试**：
  - T6 完整版：检索中、流式生成中、待审批三个崩溃点的自动恢复测试；
  - 单实例锁测试；
  - T9 端到端「运行中退出应用后恢复」场景。
- **验收**：三个崩溃点都能无损恢复并完成交付；重启不会自动批准。
- **产出**：Devlog（附崩溃恢复录屏）。

### 第 8 周 · Agent 评测

- **学**：评测设计、稳定性、提示注入与防御。
- **读**：H 第 9、10 讲；OWASP LLM01 Prompt Injection。
- **做**：
  1. 新增三类用例：超出上下文预算的长文档、诱发模型循环的资料、文档中夹带的提示注入。
  2. 针对失败用例迭代提示词与检索排序。
- **测试**（R3 完整生效）：
  - T10 完整版：多次运行与稳定性、基线对比、Markdown 报告、模型评分的人工对照；
  - 回放模式进入 PR 检查；
  - T11 每周与手动运行的评测工作流；
  - 保存第一份基线。
- **验收**：
  - 15 个资料充分的用例中至少 13 个达标；
  - 5 个原有异常用例与 3 类新用例全部按预期终止或提示；
  - 能定位每个失败发生在哪一步。
- **产出**：ADR-0006（自动化评测方法与指标），完整 Eval 报告，Devlog。

## 第三阶段：任务型 Agent 做深与轻量发布（第 9–12 周）

### 第 9 周 · 重新规划与自我修正

- **学**：反思、评估-优化循环、重新规划。
- **读**：Building Effective Agents（Evaluator-Optimizer）。
- **做**：引用校验失败时让模型自我修正，限定重试次数；执行偏离计划时重新规划。
- **测试**：T3 脚本覆盖「校验失败后修正成功」「重试达到上限后终止」；事件快照锁定修正流程。
- **验收**：评测达标率相对第 8 周基线提高，或在 Devlog 写明没有提高的原因。

### 第 10 周 · 子 Agent 与上下文隔离

- **学**：子 Agent、上下文隔离、编排。
- **读**：s04；Building Effective Agents（Orchestrator-Workers）。
- **做**：每份文档分派一个子 Agent 生成摘要，主 Agent 汇总；子 Agent 的上下文与主 Agent 隔离。
- **测试**：用 T3 为主 Agent 和子 Agent 分别编写脚本，借助记录的请求断言子 Agent 只收到自己的文档；补充事件快照。
- **验收**：长文档用例的 token 用量与达标率相对第 8 周基线有记录对比。

### 第 11 周 · 可观测、成本与多模型对比

- **学**：Agent 可观测性、成本与延迟、模型差异。
- **读**：H 第 11 讲、项目 6。
- **做**：
  1. 每步记录 token、延迟和成本，写入事件。
  2. 脱敏诊断包：只含任务 ID、事件类型、耗时与错误码。
  3. 接入第二个模型 Provider。
  4. 托盘与全局快捷键为可选项。
- **测试**：
  - 事件中观测字段的断言；
  - 诊断包扫描，确认零 API Key、零文档正文；
  - T10 增加第二个 Provider，在同一组用例上运行。
- **验收**：两个模型的对比报告；诊断包扫描通过。

### 第 12 周 · 轻量发布与复盘

- **做**：
  1. 打出本地 `.app`，不做公证和双架构。
  2. 录 2 分钟演示：时间线 → 引用跳转 → 审批 → 强杀恢复 → 自我修正。
  3. 写 12 周复盘，按「学到的概念」组织；决定第四阶段的范围，并确定任务内容的删除方式（第 13 周的记忆删除依赖它）。
- **测试**：全部测试与一次完整评测；测试报告附在复盘中。
- **验收**：演示视频与复盘发布，Eval 报告附在复盘里。

## 第四阶段：Personal Agent 能力（第 13–15 周）

在已经稳定、可评测的任务型 Agent 上补上 Personal 部分。每项能力都配评测用例。

### 第 13 周 · 长期记忆与用户偏好

- **学**：长期事实记忆与工作记忆的区别、记忆的隐私边界。
- **做**：
  1. 事实记忆存为工作区外带 metadata 的 Markdown 文件，任务开始时加载相关偏好。
  2. 任务结束后由 Agent 提议更新记忆，用户批准后才写入。
  3. 记忆可以查看和删除。
- **测试**：记忆写入需要批准、删除后不再生效的 L4 测试；新增记忆评测用例。
- **验收**：第二次运行同一用例时用上之前记住的偏好；删除记忆后不再生效。

### 第 14 周 · 主动性：定时与后台任务

- **学**：调度、后台任务、通知、错过触发的补跑。
- **读**：s08。
- **做**：应用内调度器，每周固定时间对指定工作区生成周报草稿；在后台运行并发送系统通知；草稿等待审批，不自动写盘。
- **测试**：
  - 用 `mock.timers` 测试调度与补跑；
  - 定时任务与单实例锁的交互；
  - T9 端到端「点击通知回到审批界面」场景。
- **验收**：调度触发、应用关闭期间错过触发后的补跑、点击通知回到审批，三者都由测试覆盖。

### 第 15 周 · Skills 与 MCP

- **学**：Skills 加载、MCP 协议、工具生态与权限。
- **读**：s05；MCP 规范。
- **做**：
  1. 从目录加载 SKILL.md 作为可选能力。
  2. 实现 MCP 客户端，接入一个本地 MCP 服务器作为只读工具；新工具同样经过风险分级与 Zod 校验。
- **测试**：MCP 桩服务、Skill 加载测试、新工具的风险等级测试。
- **验收**：一个 Skill 与一个 MCP 工具在真实任务中被调用并出现在时间线；评测达标率不低于第 11 周。

---

## 参考资料

- [Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)、[Effective Context Engineering for AI Agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)（Anthropic）
- DeepSeek：[API 文档](https://api-docs.deepseek.com/)、[Tool Calls](https://api-docs.deepseek.com/guides/tool_calls)、[JSON Output](https://api-docs.deepseek.com/guides/json_mode)、[上下文缓存](https://api-docs.deepseek.com/guides/kv_cache)
- [MCP 规范](https://modelcontextprotocol.io/specification/latest)
- OWASP：[LLM01 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)、[LLM06 Excessive Agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)
- [SQLite FTS5](https://www.sqlite.org/fts5.html)、[SQLite 事务](https://www.sqlite.org/lang_transaction.html)、[Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)、[Node.js 文件系统](https://nodejs.org/api/fs.html)、[Node.js 测试运行器](https://nodejs.org/api/test.html)
