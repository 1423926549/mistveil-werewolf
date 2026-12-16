# 雾隐镇 · Architecture

**Updated:** 2026-12-16 · [GDD](GDD.md)

## Shape

单进程、零运行依赖：`server.mjs` 提供同源静态文件与 Magpie 代理，浏览器内加载 ES Modules。没有构建、打包、数据库或远程服务。

```
index.html → app.js（视图字符串 + 异步流程）
               ├─ engine.js   纯函数规则：createGame / beginNight / resolveNight / castVotes / shootHunter
               ├─ ai.js       buildPrompt / parseAIJson / normalizeAIResponse / demoAIResponse
               └─ icons.js    内联 SVG
server.mjs:  public/ 静态托管（含 CSP） + /api/health + /api/magpie/status + /api/magpie/chat
```

## Data flow

1. `app.js` 启动 `refreshStatus()` → `GET /api/magpie/status` → `server.mjs` 并行请求网关 `/`、`/v1/models`。
2. `startNewGame()` 调 `createGame({userRole, seed, model, mode})`。UI 用 `app.prompt` 的 Promise 挂起等待人类选择；`app.loading` 驱动 AI 思考态。
3. 每个 AI 行动：`buildPrompt(task, state, playerId)` → `POST /api/magpie/chat` → `parseAIJson` → `normalizeAIResponse` → `setAIMemory` → 引擎状态迁移。
4. 引擎状态是唯一事实来源。`state.transcript` 是公开事件列表（`dawn/order/speech/vote/hunter`）；`state.privateLog / seerChecks / potions / night.wolfProposals / aiMemory` 是私密或调试数据。`publicBrief()` 和 `privateBrief()` 分别投影到提示词，绝不直接传 state。
5. 终局：`finishGame()` 将 game 写入 `localStorage['mistveil.lastgame.v1']`，`app.view='result'`；`app.lastGame` 用于封面「上局复盘」。

## State machine

`roleReveal → beginNight → night → resolveNight → dawn → (pendingHunter→shootHunter) → startSpeeches → speeches → addSpeech×N → vote → castVotes → voteResult → (pendingHunter) → beginNight (round+1) … → winner → over`

- `state.phase`：`roleReveal | night | dawn | speeches | vote | voteResult`
- `state.winner`：`{side:'good'|'wolves', reason}`，由 `computeWinner` 在死讯/投票/猎人结算后给出。
- 一轮只允许一次女巫用药（`night.witchDecided`）；`pendingHunter` 有值时先结算开枪，再判胜负。
- `window.__MISTVEIL__.app` 是端到端脚本读取状态用的调试句柄（本地单机，无安全影响）。

## Files

| Module | Responsibility |
|---|---|
| `public/js/engine.js` | 所有规则：`ROLE_DEFS`、`createGame`、`beginNight`、`setWolfTarget`、`setSeerCheck`、`setWitchAction`、`resolveNight`、`startSpeeches`、`addSpeech`、`castVotes`、`shootHunter`、`computeWinner` |
| `public/js/ai.js` | 提示词（`buildPrompt` 六任务）、`privateBrief` / `publicBrief`、`parseAIJson`、`normalizeAIResponse`、`setAIMemory`、`demoAIResponse` |
| `public/js/app.js` | 视图模板（landing/setup/game/result/modal）与异步编排 `runGameLoop`、`askAI`、`askUser` |
| `server.mjs` | `createServer`、`startServer`、`readGatewayStatus`、`proxyChat`、静态与安全头 |
| `tests/*.test.mjs` | 29 条 `node:test`（规则 14 / AI 11 / 服务 4） |
| `scripts/e2e.mjs` | 真实 Magpie + Playwright 完整对局验收入口 |
| `public/css/app.css` | 设计 tokens、响应式（1320/1120/980/820/620/390）、reduced motion |

## Data & config

- 引擎常量：`ROLE_DECK`（九张）、`ROLE_COUNTS`、`ROLE_DEFS`、`SEATS`（9 个名字/头衔/性格）、`SPEECH_MAX=360`。
- `localStorage`: `mistveil.settings.v1` = `{model}`；`mistveil.lastgame.v1` = 上局完整 game 快照。没有中途存档。
- 环境变量见 README：`PORT`、`HOST`、`MAGPIE_GATEWAY_URL`、`MAGPIE_DEFAULT_MODEL`、`MAGPIE_API_KEY`、`MAGPIE_CHAT_TIMEOUT_MS`。

## Constraints and security

- 只监听 `127.0.0.1`；CSP：`default-src 'self'`、禁止 `object-src`/`base-uri`；静态路径用 `path.resolve` 限制在 `public/`；chat 代理只接受白名单字段并有大小/长度上限。
- 私密隔离：`privateBrief` 只取当前玩家的角色、查验、药水/队友；`publicBrief` 不含身份或死因；AI 提示词不该含 state 对象本身。
- 无第三方前端资源（字体走本机；无外链脚本/图片），离线可打开静态壳，但真实 AI 需要本地 Magpie。
- 前端持有全部游戏状态的本地推理单机游戏：可被玩家用 devtools 查看，not a competitive anti-cheat target.

## Test evidence

- `node --test` → 29 pass / 0 fail（见 README 的 Evidence）。
- `E2E_ROLE=seer node scripts/e2e.mjs` → PASS：2 轮、16 条发言、95 秒、无浏览器错误。
- `scripts/responsive-sweep.mjs` → 2560/1280/768/390 四档全 0 overflow。
