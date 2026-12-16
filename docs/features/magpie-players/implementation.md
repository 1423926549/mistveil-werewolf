# 本地 Magpie AI 玩家: implementation

**Updated:** 2026-12-16 · [Design](design.md) · [Testing](testing.md)

## Approach

把「发现模型」「转发请求」「拼提示词」「解析并校验」「记忆」「兜底」拆开：服务器只做一个窄代理；`ai.js` 只做纯文本与校验；`app.js` 的 `askAI(task,g,pid,extra)` 把四步串起来。

## Code map

| File / module | Role in this feature |
|---|---|
| `server.mjs` → `readGatewayStatus`, `proxyChat`, `cleanChatBody` | 读 `/` `/v1/models`；安全转发 `/v1/chat/completions`；白名单/上限/超时/错误映射 |
| `public/js/ai.js` → `buildPrompt`, `privateBrief`, `publicBrief` | 六类系统提示与用户任务；公开 vs 私密投影 |
| `parseAIJson`, `normalizeAIResponse`, `cleanSpeech`, `setAIMemory` | 容错解析、严格约束、清洗、逐玩家记忆 |
| `app.js` → `askAI`, `callModel`, `wolfStep`, `seerStep`, `witchStep`, `speechPhase`, `votePhase`, `resolveHunter` | 并发/串行调用、重试、兜底与状态迁移 |
| `demoAIResponse` | 离线演练模式（`config.mode === 'demo'`） |

## Data and config

- 网关 URL `MAGPIE_GATEWAY_URL`（默认 `http://127.0.0.1:3425`），模型 `config.model`，每次请求 `response_format:{type:'json_object'}`，`stream:false`。
- `app.status = {online, gateway:{name,version}, models:[{id,display_name,context_length,reasoning}], recommended, modelCount, latencyMs}`。
- 无持久化密钥；`localStorage['mistveil.settings.v1']` 只存上次选择的模型 id。

## Deviations from design

无。为性价比/稳定，AI 的输出均按 JSON 对象校验；若模型只给文本，走一次重试后兜底。

## History

- 2026-12-16: implemented.
