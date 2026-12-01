# DeepSeek SSE 夹具

T2 本机模拟 DeepSeek（`test/support/fake-deepseek.ts`）回放的流式响应，每个 SSE 事件以空行结束。

手写夹具：按 DeepSeek 流式格式合成，内容短，测试逐条断言事件。

- `text.sse`、`tool-call.sse`：普通回答与工具调用，含 `: keep-alive` 注释与用量统计。
- `truncated.sse`：在 `[DONE]` 之前结束的流，用于测试未完成的响应。
- `not-a-stream.sse`：成功状态码但内容不是 DeepSeek 数据块，用于测试无法解析的响应。

录制夹具：`npm run record:deepseek` 用真实 Key 跑一次工具调用往返后写入，保留真实响应的形态（首块空思考、末块 `reasoning_content: null`、无思考的工具调用、逐字切分）。测试只断言稳定的结论（结束原因、工具名与参数、拼接结果、用量），重新录制后不需要改断言。

- `recorded-tool-call.sse`：第 1 轮，模型调用 `get_current_time`。
- `recorded-answer.sse`：第 2 轮，模型根据工具结果回答。

录制只在本机手动执行，脚本会去掉响应 ID、时间戳与指纹；工具调用 ID 保留，回放时用它关联工具结果。提交前人工检查内容。
