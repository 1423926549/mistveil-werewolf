# 九人局规则引擎: implementation

**Updated:** 2026-12-16 · [Design](design.md) · [Testing](testing.md)

## Approach

一个无 DOM、无网络的同步状态机：输入是普通对象 `state` 和动作参数，动作直接修改 state，调用方按 phase 推进。这样 Node 的 `node:test` 可以直接玩完整局，UI 只负责 `app.game` 的读与渲染。没有采用纯字符串模拟对话或外部服务，因为规则必须离线、确定、可复算。

## Code map

| File / module | Role in this feature |
|---|---|
| `public/js/engine.js` | 全部规则；导出 `ROLE_DEFS / ROLE_DECK / ROLE_COUNTS / SEATS / ROLE_ORDER / GOD_ROLES / ROLE_OPTIONS` |
| `createGame`, `beginNight` | 发牌、洗牌（`mulberry32`）、进入 night |
| `setWolfTarget`, `recordWolfProposals`, `setSeerCheck`, `setWitchAction`, `resolveNight` | 夜晚行动与结算、`seerChecks`、`potions`、`pendingHunter` |
| `startSpeeches`, `currentSpeaker`, `addSpeech`, `castVotes`, `shootHunter`, `computeWinner` | 白天到终局 |
| `publicDawnText`, `seatLabel`, `findRole`, `alivePlayers`, `aliveIds` | 展示与提示词共用的小查询 |

## Data and config

- `ROLE_DECK` = 3 `werewolf` + 3 `villager` + `seer` + `witch` + `hunter`（`ROLE_COUNTS` 同值）。
- `state.phase` = `roleReveal / night / dawn / speeches / vote / voteResult`；`state.winner` = `{side, reason}` 或 `null`。
- `night.witchDecided` 保证每晚至多一瓶药；`pendingHunter` 保证猎人先结算；`transcript` 只记公开事件。没有持久化（`localStorage` 由 app 负责 lastgame）。

## Deviations from design

无。实现时补了一个默认守卫：`setWitchAction` 的第二次调用会抛 `女巫今晚已经用过药了（每晚至多一次）`，对应设计 Rules 2。

## History

- 2026-12-16: implemented.
