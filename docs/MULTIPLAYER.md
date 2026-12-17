# 雾隐镇 · 多人桌面版设计

**Updated:** 2026-12-16 · **Version:** 2.0 · [README](../README.md) · [Architecture](ARCHITECTURE.md)

## 一句话

把雾隐镇从「固定九人的单机网页」升级成「**Windows 桌面端 + 异地互联网房间 + 各自本地 Magpie**」：邀请朋友、6–18 人自由设人数、每个空位手动补 AI、每个 AI 座位可选不同模型；房主和受邀好友都能补 AI，也能全桌都设 AI。

## 产品规则

- **桌面优先**：Electron 45.7.0 窗口加载本机回环的 `/multi.html`；服务端在 Electron 主进程内随机端口启动。**v2.1 已移除独立单人入口**：`/` 直接是多人桌；只有一个人时就是单人模式。
- **房间**：6 位房间号（去易混字符），房主建 6–18 人房并默认入座 1 号。好友通过房间号 + 昵称加入，自动入最低空位；满座也可以观战。
- **座位类型**：`empty | human | ai`。真人可入座/离席换位；空位任何人可「补 AI」或「入座」。
- **补 AI 权限**：任何已入房成员（房主 + 全部好友）都能补自己或空位 AI；只有 AI 的提供者或房主可以换它的模型 / 移除它。房主额外拥有「改人数」「开始游戏」「全桌设 AI」「再来一局」「回大厅」。
- **不同 AI**：每个 AI 座位只存一个 `modelId/modelName`；每次行动由该座位提供者的客户端用**该座位 modelId**调自己本机 `POST /api/magpie/chat`。一个会员可以补多个 AI，每个可设不同模型。
- **全桌人机**：房主「全桌设为 AI（观战）」把真人席都转 AI（已有 AI 的模型保留），全体真人转观战，直接开局。也可先「离席」再一键补满。
- **各自本地 Magpie**：页面的 `/api/magpie/status?gateway=...` 与 `/api/magpie/chat`（body.gateway）走同源本地 server，再连该成员自己设置的 Magpie 地址（`A.magpieUrl`，默认 `http://127.0.0.1:3425`，可改本机/局域网地址，只存各自 localStorage）。房间服务端从不下场调任何人的模型；它只发任务、收结果。服务端只允许 loopback/私网地址，避免成为公网 SSRF。
- **可变人数**：6–18。`wolves = max(2, floor(N/3))`；`N≥7` 神职三个（预言家、女巫、猎人），`N=6` 为预女二人；余下平民。9 人仍为 3/3/3。

## 账户、身份与安全

- 无账号系统：`createRoom` 建 `memberId + 32位随机 memberToken`；所有 room API 都带这两个凭证。客户端只存 localStorage。
- 无评分/防作弊承诺：这是朋友局游戏；补 AI 的提供者可在自己浏览器里见该 AI 的提示词底牌（本地 Magpie 的必然）。服务端只保证「不把别人的底牌发给你的普通 view」。
- 房间状态内存；无持久化。服务器重启/超时房间失效；房间只留最近 40 条动态。
- CORS：只有 `/api/rooms/*` 开 `Access-Control-Allow-Origin:*` 并支持 OPTIONS；静态 CSP 对 `multi.html` 允许 http/https 连接（给跨域 room hub）。
- 公网部署建议：`HOST=0.0.0.0 PORT=8787 node server.mjs` + 防火墙 + HTTPS 反代；客户端「联机服务器」填 `https://your-host`。该服务只做轻量 JSON API。

## 房间服务 API（`server.mjs` 挂载 `src/room-hub.mjs`）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/rooms` `{nickname,seatCount}` | 建房，默认把房主坐 1 号。返回 `roomCode,memberId,memberToken,view` |
| GET | `/api/rooms/preview?code=` | 公开预览：房主名、座位占用、状态、能否加入 |
| POST | `/api/rooms/join` `{code,nickname}` | 加入并自动入空位（没有空位则以观战加入） |
| GET | `/api/rooms/state?code=&memberId=&token=` | 取「我的裁剪 view」；每次 poll 会顺手 tick 时间阶段 |
| POST | `/api/rooms/command` `{code,memberId,memberToken,type,payload}` | 统一命令入口（见下） |

命令 `type`：`claimSeat` `{seatId}` · `leaveSeat` · `addAI` `{seatId,modelId,modelName}` · `updateAI` `{seatId,modelId,modelName}` · `removeAI` `{seatId}` · `fillAI` `{modelId,modelName}` · `makeAllAI` `{modelId,modelName}` · `setSeatCount` `{count}` · `startGame` · `action` `{taskId,action}` · `rematch` · `reopenLobby` · `leaveRoom`。

错误统一 `{ok:false,error:{code,message}}`，HTTP 400/401/404。

## 服务端权威的任务状态机

客户端只做两件事：轮询 `/api/rooms/state`（550ms）看 `revision` 是否变；看见 `view.tasks` 里的**自己的**任务时，真人渲染按钮/AI 客户端自动跑本地 Magpie。服务端是唯一规则裁判。

`lobby → playing → finished`

`playing` 的 `stage.kind`：

1. **wolf**：所有存活狼各得一个 `wolf` 任务（`allowedTargets`=存活非狼；`teammateIds`）。全员交回后按 `E.recordWolfProposals` 多数取、平票随机 → seer。
2. **seer**：存活预言家得任务（非自己）；调用 `E.setSeerCheck`（写 `seerChecks`）→ witch。
3. **witch**：存活女巫得 `witch` 任务（`victimId`、`allowedTargets`、自己的 potions 在 `privateSeats`）；`save|poison|none` → `E.resolveNight` → dawn。
4. **dawn**：`{deaths,endsAt}` 公开 1.3s → 若猎人被狼刀 → hunter；若已有 winner → gameover；否则 speech。
5. **speech**：按 `E.startSpeeches` 顺序每次只给当前发言者一个 `speech` 任务；`E.addSpeech` 后下一人，全部讲完 → vote。
6. **vote**：所有存活者各一 `vote` 任务（`allowedTargets` 不含自己）；收齐调 `E.castVotes` → voteResult。
7. **voteResult**：票型板 1.9s → 若被放逐猎人有 pending → hunter；winner → gameover；否则下一夜（`E.beginNight` 自动 round+1）。
8. **hunter**：`{hunterId,trigger,allowedTargets}` → `E.shootHunter`（target 可 null=放弃）→ 胜者 gameover，否则回对应阶段。
9. **gameover → finished**：`buildView` 此时才放全 seat.role 与 `memories`；可 `rematch`（同座位新 role 新 seed）或 `reopenLobby`。

`tick(room)` 只有 `dawn/voteResult` 带 `endsAt`，由下一次 state poll 触发（不需要独立的定时器）。

## 隐私视图（buildView）

发给成员 M 的 view 只包含：

- 公共：`roomCode,revision,serverNow,status,you{nickname,isHost,seatId},room,members,feed,seats[]`（id/name/kind/ownerName/modelId/modelName/alive/deathRound/isYou/isOwnedAI/role：仅自己人席或 finished 时有 role）、`stage`（kind/round/deaths/endsAt/hunterId...）、`transcript`、`speech`、`vote`、`winner`、`tasks`（**仅 M 为 owner 的座位**）、`privateSeats`（**仅 ownerId=M 的席**：role,camp,teammateIds,seerChecks,potions,memory）、`memories`（仅 finished）。
- 绝不含：服务端完整 `night`、`players.role` 全表、别人的 `tasks/privateSeats`、别人的 `aiMemory`。

测试断言：好友 view 的 public seats 未终局只有自己席 role 非 null；host `privateSeats` 不含 guest 席；guest `privateSeats` 只含自己+自己补的 4 个 AI；view 无 `night`/`players` 字段。

## 对局的 AI 客户端

`public/js/multi-ai.js`:

- `agentStateFromView(view,seatId,task)`：从该席 `privateSeats` 与 public seats 临时拼一个旧版 `buildPrompt` 能吃的 state。只为这个 agent 补自己的 role 与（若为狼）所有狼队友的 role；其他席 role=null。
- `buildAgentPrompt(view,task)` → 原 `buildPrompt` 六任务提示（同一套 `privateBrief/publicBrief`、人格、记忆）。
- `normalizeAgentResponse` → 原 `normalizeAIResponse` 再校验；失败自动重试 1 次；仍失败 `fallbackAgentAction`（如女巫 none / 发言“这轮先过”）保证不卡。
- 每次成功把 `memory` 作为 action 里附带，服务端 `setAIMemory(g,seatId,memory)` 写回 `g.aiMemory[seatId]`。

`multi-app.js autoProcess(view)`：对 `view.tasks` 中 `seat.kind==='ai'` 的任务 `callLocalChat(prompt, seat.modelId)` → 校验 → `POST /api/rooms/command action`；`processing Set` 防重复；`agent` 是 AI 但对方 owner 才会出现在自己 view.tasks，故只由提供者客户端跑。

## Electron

- `electron/main.cjs`：单实例锁 → `app.whenReady` → 动态 import `server.mjs` 的 `startServer({port:0,host:'127.0.0.1'})` → 建 1460×960、min 980×680 窗口 → `loadURL(`${url}/multi.html`)`。`autoHideMenuBar`，外部链接走 `shell.openExternal`，禁止外部导航；`window-all-closed` 退出。
- `electron/preload.cjs`：`contextBridge.exposeInMainWorld('mistveilDesktop',{isDesktop:true,platform,electron,roomServerUrl:process.env.MISTVEIL_ROOM_SERVER_URL||''})`。
- `package.json` → `main: electron/main.cjs`, `desktop: electron .`, `desktop:pack: electron-builder --win --dir`, `desktop:dist: electron-builder --win nsis`；`build.files` 只打 electron/public/src/server.mjs/package.json；`build.icon` 由 `build/icon.ico` 自动读；win 目标只有 nsis（v2.2.1 起取消 portable），产物 `Mistveil-Werewolf-<version>-Setup-x64.exe`。
- 产物：dist/win-unpacked 运行测试过；未签名（无证书）。

## 验收摘要（2026-12-16）

- `node --test` → 38/38（29 v1 + 9 multi）。
- `node scripts/e2e-multi.mjs` → PASS，详见 README。
- 两次 PASS。最近一次：房间 88N369，host 6 人，3 号 guest 补 AI `workbuddy/deepseek-v4.1-flash`，4–6 号 host 补 `auto/deepseek-v4.1-flash`；2 humans + 4 AI；55s 到「好人阵营胜利」round3、transcript17；host 4 次 / guest 4 次操作；浏览器网络请求记录到两种模型都被实际调用。
- Electron dev + packaged exe 都加载 `multi.html`, desktop flag true, 28模型.

## v2.1（2026-12-17）· 公网部署 + 每人地址

- **公网入口**：`https://xiaolihua.xyz/werewolf` → nginx `/werewolf/` 反代 → `127.0.0.1:8787` 的 `mistveil-room-hub.service`（`/opt/mistveil-werewolf`）。`/werewolf/api/health` 200；桌面 preload 未设 `MISTVEIL_ROOM_SERVER_URL` 时默认 `roomServerUrl=https://xiaolihua.xyz/werewolf`。页面/JS/CSS 已改为相对路径以便子路径部署。
- **每人 Magpie 地址**：`multi-app.js` 保存 `prefs.magpieUrl`，`localPill()` / 大厅「改我的 Magpie 地址」打开 `renderMagpieModal`；`refreshLocalStatus` 和 `callLocalChat` 分别带 `?gateway=` 与 `body.gateway`；server 的 `gatewayOverride(raw,fallback)` 校验 http(s)+loopback/私网。有效地址→在线28模型；错端口→离线；公网地址→HTTP400。
- **滚动**：`render()` 先把旧 `#mchronicle` `scrollTop` 与 `scrollHeight - scrollTop - clientHeight <=24` 记为 stickBottom，重建 DOM 后仅当 stickBottom 才设置 scrollTop=scrollHeight，否则恢复旧 top；`multi.css .mgame .chronicle{scroll-behavior:auto}` 去掉 smooth 造成的从顶滑到底。
- **单机入口删除**：`multi-app` 首页移除 href=`/` 链接；`server.mjs serveStatic` 把 `/`、`/index.html` 都映射 `/multi.html`；旧 `app.js` 只保留历史源码。

## v2.2（2026-12-17）· 整盘记录导出

- **数据**：`room-hub._resolveNightStage` 每轮在 `g.nightRecords` 里记 `{round,wolfProposals,wolfTarget,seerChecks,witchAction,poisonTarget,saved,deaths}`；`_gameSeats` 加 `deathCause`；`buildView` 只在 `status==='finished'` 时附 `nightRecords`，并带 `room.startedAt/finishedAt`。未终局绝不下发。
- **构建器**：`public/js/game-record.js` 纯函数 `buildGameRecord(view,meta)`（schema `mistveil.game-record`, v1）、`recordToMarkdown(record)`、`safeFilename(code,ext)`。Markdown 含底牌表、逐轮夜行动/发言/投票/猎人、AI 私语。
- **UI**：终局页操作加「导出整盘记录」→ `renderExportModal`（预览 + `export-record-md` / `export-record-json` / `copy-record-md`）；`downloadText` 用 Blob + anchor.download。
- **测试**：`tests/game-record.test.mjs` 5 条；`tests/multi.test.mjs` 终局断言 `nightRecords` 与 `deathCause` 且在开局 view 不存在；`scripts/e2e-multi.mjs` 终局后实际下载 md/json 并验证。

## v2.3（2026-12-17）· 平衡修复：多人桌默认屠城

- **问题实测**：旧规则（屠边 + 绑票）下，300 局无协作随机策略模拟狼胜 280 / 好人 20（93%）；历史 E2E 也 7/8 狼胜。原因：9 人 3 狼开局，首夜刀一人后 3v5，白天错投一个好人就 3v4，第二夜再刀一个到 3v3 直接「绑票」；再加上 3 平民 / 3 神任一边全灭即胜，好人一次失误就结束。
- **v2.3 默认规则 `winRule:'city'`**：只有**所有好人出局**才狼人胜（不再屠边、不再绑票）；狼全灭 → 好人胜。`RoomHub._enforceWinRule(room)` 在 `E.resolveNight / E.castVotes / E.shootHunter` 后统一裁剪旧 `computeWinner` 的狼胜结果；全员好人都出局时重写文案为「所有好人都已出局——狼人完成了屠城。」`new RoomHub({winRule:'classic'})` 可切回旧规则。
- **AI 好人加强**：`ai.js` ROLE_GOAL 要预言家尽早起跳报查验/归票；voter 跟票归票；放逐投票 brief 明确要求好人集中票投最可疑狼人、不要分散或弃权。系统提示胜负文本同步成 v2.3 屠城。
- **测试**：`tests/multi.test.mjs` 新增 v2.3 屠城回归；`npm test` 44/44。无信息随机策略基线的好人胜率 6.7%→15%（仅是下限；真人 / LLM 有发言信息应更高）。

## 未完/边界

- 未搭建永久公网 hub；按 README 的部署命令使用自己的主机。没有账号、好友列表、对局历史。
- 房主离开视为放弃本地会话（room 仍留内存）；访客中途离开会让其座位缺任务卡住——熟人间避免。可加超时/托管，未做。
- 没有全 AI 加速开关（每步按真实延迟）；全 AI 6人从 API 测试可结束，桌面 E2E 未跑全 AI（用 2 human + 4 AI）。
- 6 人无猎人；7+ 加猎人；18 人以上未开放。多人 `roleSummary` 只返回给 finished。
