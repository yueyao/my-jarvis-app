# My Jarvis 工程质量约束

适用于普通 PR 和 AI Worker。提交前运行 `npm run check`。CI 的 `static` 任务在 Ubuntu 上检查格式、Lint 和类型，`verify-pr` 任务在 macOS 上另行检查生产依赖、密钥、改动行覆盖率，并启动打包后的应用验证授权目录的重启恢复。仓库维护者管理 GitHub 的必过状态设置。

## 自动检查

| 项目 | 门槛与原因 | 本地复现 |
| --- | --- | --- |
| 格式 | 源码、测试和工程配置使用两空格、单引号、无分号。评测资料保留原始字节，以保持引用位置有效。 | `npm run format:check` |
| 类型与异步 | 严格检查 TS 和 Vue，包括索引访问、可选属性、返回路径和 switch 穿透。Promise 要 await、返回，或显式处理拒绝。禁止裸 void、显式 any、不安全的调用与非空断言。node:test 注册调用可直接使用。 | `npm run typecheck`、`npm run lint` |
| 复杂度与 Vue | 生产函数圈复杂度最多 10、控制流嵌套最多 3 层，使错误路径可以逐项检查。列表使用稳定的业务标识。禁止修改 props、在 computed 中产生副作用和使用 v-html。富文本入口单独审查。 | `npm run lint` |
| 进程边界 | 主进程可依赖 core、shared。core 可使用 Node，shared 保持环境无关。preload 仅访问 Electron 桥接、自身模块和 shared。renderer 仅访问自身、shared 和已审查的浏览器包（Vue、Pinia、Zod）。规则解析相对路径、TS 别名、重导出与动态导入。 | `npm run lint` |
| 测试发现 | src 和 eval 下的 *.test.ts 归 Node；*.electron.test.ts 单独归 Electron，以使用正确的原生 ABI。保留夹具目录作为纯数据。禁止提交聚焦测试；跳过必须写出原因。 | `npm test` |
| 核心覆盖率 | src/core、src/shared、src/main/security、src/renderer/composables 新增和修改的可执行行合计至少 80%。主进程的特权校验和渲染层状态逻辑写成不依赖 Electron 与 DOM 的模块，以便在 Node 下测试。以 Istanbul 语句起始行和函数入口计数，合并两套 V8 数据。未加载的文件计零，空白、注释和纯类型不计入。 | `npm run test:coverage` 后运行 `npm run check:coverage -- <基准提交>` |
| 安全 | 生产依赖的 high、critical 漏洞阻断。Gitleaks 扫描提交范围与暂存补丁，输出脱敏。扫描工具失败同样中止 CI。生产日志只经受审查的入口输出允许字段，启动异常仅记录事件和白名单错误码。 | `npm run check:deps`、安装 Gitleaks 后执行 `bash scripts/ci/check-secrets.sh <基准提交>` |

PR 在 GitHub 生成的合并预览上验收，以该版本与目标分支的 merge base 对齐行号，AI 候选为应用补丁前的 revision。普通推送使用推送前的提交。未指定参数的本地覆盖率命令比较 HEAD 与工作区（含新文件）。源码或测试改变后重新生成 V8 数据。

## 回归与审查

- 修复缺陷时在 PR 写出触发条件、回归用例及其可观察结果。替换或删除回归测试，写明接替用例和理由。
- 工作区访问变更必须覆盖授权路径、目录穿越和软链接逃逸。状态机变更覆盖非法转换、事件写入失败回滚和重启恢复。
- 新增特权 IPC 时，主进程验证调用来源；有载荷时在边界校验数据。测试拒绝未授权来源、非法载荷，并验证正常路径。日志、测试与截图使用合成资料。
- 类型、门槛、工具版本或忽略范围的改动须由维护者在普通 PR 中说明影响。AI 验收在安装依赖前从可信工作流提交读取校验脚本，核对候选的检查配置与工具。

## 例外

ESLint 的临时规则例外登记在 `scripts/ci/lint-exceptions.json`。每条只覆盖一个实际文件和一个规则，提供 `file`、`rule`、`owner`、`reason`、`expires`（UTC 日期）；到期当天 lint 失败。ESLint 禁用行内配置，零警告门槛会拦截行内降级；确有需要时通过上述限时例外申请。仅负向类型测试可使用附有说明的 `@ts-expect-error`。覆盖率排除指令、未说明的测试跳过和降低门槛来消除当前失败均不接受。
