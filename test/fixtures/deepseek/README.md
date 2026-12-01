# DeepSeek SSE 夹具

T2 本机模拟 DeepSeek（`test/support/fake-deepseek.ts`）回放的流式响应，每个 SSE 事件以空行结束。

- `text.sse`、`tool-call.sse`：按 DeepSeek 流式格式手写的合成夹具，含 `: keep-alive` 注释与用量统计。用 `npm run record:deepseek` 录制真实响应后替换。
- `truncated.sse`：在 `[DONE]` 之前结束的流，用于测试未完成的响应。
- `not-a-stream.sse`：成功状态码但内容不是 DeepSeek 数据块，用于测试无法解析的响应。

录制只在本机手动执行，脚本会去掉响应 ID、时间戳与指纹。提交前人工检查内容。
