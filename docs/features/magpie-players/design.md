# 本地 Magpie AI 玩家

**Status:** implemented · **Updated:** 2026-12-16 · [GDD](../../GDD.md) · [Implementation](implementation.md) · [Testing](testing.md)

八位 AI 镇民不是脚本：它们的发言、投票、狼刀、查验、女巫用药和猎人开枪，都由本机 Magpie 网关上的大模型现场生成。玩家要在设置页看到「本地 Magpie 已连接 · N 个模型」，并感到每个 AI 都在为自己的阵营下注。

## Rules

1. 启动时 `GET /api/magpie/status` 读网关 `/` 与 `/v1/models`；页面下拉框的每个模型都来自返回列表，默认推荐 `auto/deepseek-v4.1-flash`。
2. 浏览器只向同源 `POST /api/magpie/chat` 发请求，`server.mjs` 再转发到 `http://127.0.0.1:3425/v1/chat/completions`。只允许白名单字段、限制 240k 字符上下文、120s 超时。
3. 六种 AI 任务：`speech`、`vote`、`wolf`、`seer`、`witch`、`hunter`。每个都用 `buildPrompt(task,state,playerId)` 生成 system+user 两条消息。
4. 每位 AI 的上下文只有：公开记录 `publicBrief(state)` + 自己的 `privateBrief(state, playerId)` + 上一轮自己写的 `aiMemory`。其他玩家底牌、夜行、私密备忘不进入。
5. 要求只输出 JSON；`parseAIJson` 容忍代码围栏、前后闲话、`<think>`；`normalizeAIResponse` 校验 target 是否存活/非自己/非狼队友、药水是否可用，不合格返回 null。
6. 失败重试一次（带纠错提示）；仍失败用身份相符的 `fallbackSpeech / fallbackVoteTarget / fallbackSeerTarget` 等兜底。AI 卡死不能卡住整局。
7. 每次有效响应把 `memory` 写进 `state.aiMemory[playerId]`（30–160 字）；狼队夜刀是每位存活狼人各提一个目标，按多数取（平票随机）。
8. 无 Magpie 时「离线演练模式」用 `demoAIResponse` 的轻量随机策略；界面标明它不是真实 AI。

## Numbers

| Name | Value | Unit | What to watch in playtests |
|---|---|---|---|
| 采样温度 | speech 0.9 / vote 0.7 / wolf 0.7 / seer 0.5 / witch 0.4 / hunter 0.6 | — | 发言太模板或太离谱时调整 |
| max_tokens | 420 / 160 / 180 / 160 / 200 / 160 | token | 截断会导致 JSON 失败；watch retry rate |
| 上下文大小 | 约 900–2500 中文字 | 字 | 白天变长后是否仍保留重点 |
| 实测延迟 | 单条 speech 约 3.4 秒；整局 95 秒 | 秒 | 等待感能否被思考动画承载 |

## Edge cases

- 模型返回非 JSON / 缺字段 / 投自己 / 投死人 / 狼刀队友 → 校验失败，纠错重试一次 → 兜底。
- Magpie 未启动 → 状态 `online:false`，设置页提示启动 Magpie；开始按钮禁用，只允许离线演练。
- 某模型不在列表（被移除）→ 回退到 `recommended`；改模型不改规则。
- 并发：投票对所有 AI 并行请求，发言按顺序串行；结果写入各自 `aiMemory` 前校验正常。

## Open questions

- [ASSUMPTION] 只实测了 `auto/deepseek-v4.1-flash`；其他 20+ 个模型是可选列表，质量因模型而异。
- [ASSUMPTION] 一位 AI 的作弊/幻觉只能靠提示与校验约束，不做外部裁判二次打分。

## History

- 2026-12-16: implemented; source `public/js/ai.js`, `server.mjs`, `public/js/app.js`.
