# 本地 Magpie AI 玩家: testing

**Updated:** 2026-12-16 · [Design](design.md) · [Implementation](implementation.md)

## Acceptance criteria

- [x] `parseAIJson` 能读普通 JSON、代码围栏、前后闲话、`<think>`，非对象返回 null。 *(`tests/ai.test.mjs` › parseAIJson)*
- [x] 每位 AI 的 `privateBrief` 只含自己的底牌与私密信息；`publicBrief` 不含其他玩家底牌、死因、夜行。 *(`tests/ai.test.mjs` › privateBrief、publicBrief)*
- [x] 提示词包含自己身份、规则、公开记录，不夹带他人「【预言家】/【女巫】/【猎人】/【狼人】」底牌。 *(`tests/ai.test.mjs` › buildPrompt 两则)*
- [x] 非法 JSON 字段（投自己、投死人、狼刀队友、无解药却 save）归一化为 null。 *(`tests/ai.test.mjs` › normalizeAIResponse 三则)*
- [x] `/api/magpie/status` 整理模型列表，网关离线返回 `online:false`；`/api/magpie/chat` 只转发白名单并映射错误。 *(`tests/server.test.mjs` 4 则)*
- [x] 真实 Magpie：`E2E_ROLE=seer node scripts/e2e.mjs`，2 轮 16 条发言 95 秒终局，无 pageerror/console error。 *(browser check 2026-12-16: 无头 Chromium 1440×900，真实 127.0.0.1:3425，自动选人/发言)*
- [ ] 其他模型（非 `auto/deepseek-v4.1-flash`）的完整一局质量尚未逐个人工试玩。 *(not proven)*

## Playtest checks

1. 在设置页切换主脑模型，开始一局；AI 发言应当仍走 JSON 校验。若断网/关 Magpie 再刷新，状态应显示未连接并只能离线演练。
2. 让 AI 描述上一轮某人的发言：`aiMemory` 应只保留自己的 30 字备忘，而不是复制别人的私密信息。

## History

- 2026-12-16: criteria written; 11 AI tests + 4 server tests + 1 real browser e2e pass.
