# 终局复盘与局间留档

**Status:** implemented · **Updated:** 2026-12-16 · [GDD](../../GDD.md) · [Implementation](implementation.md) · [Testing](testing.md)

终局后，玩家不只是看到「谁赢了」，而是看见一整夜如何走到这里：九张底牌全部揭晓、完整公开时间线可回看、每位 AI 镇民留下最后的私密备忘。上一局还会留在封面，可反复复盘或再开一局。

## Rules

1. 一旦 `state.winner` 置位：`finishGame(g)` → `app.view='result'`，并 `localStorage['mistveil.lastgame.v1']` 存完整 game 快照。
2. 终局页固定包含：胜负大字 + 原因、你的底牌与胜负、9 张「底牌揭晓」卡（角色、阵营、存活到·第 N 天离场）、完整夜案时间线、「AI 镇民的私语」（每人最后 `aiMemory.text`）。
3. 操作：`再开一局`（同设置新 seed 立刻发牌）、`换一种身份`（回设置）、`回到封面`（封面显示「上局复盘 · 好/狼胜 · 第 N 天」可点击）。
4. 上一局复盘用存档克隆渲染，不重新调用 AI；只有已结束的局会写入，没有中途存档。
5. 狼队提案 `night.wolfProposals` 等内部数据在终局存在 state 中，但不在公开界面放出；AI 私语只在终局出现。

## Numbers

| Name | Value | Unit | What to watch in playtests |
|---|---|---|---|
| 揭晓卡 | 9 | 张 | 小字是否仍能读 |
| 私语 | 每 AI ≤160 | 字 | 是启发还是噪声（playtest 主观） |
| 上局存档 | 1 | 份 | localStorage 是否足够（~20–40KB） |
| 复盘回看 | 完整 timeline | 条 | 超过 30 条时滚动不卡 |

## Edge cases

- 无 `aiMemory`（AI 全部兜底）→ 显示「这一局的 AI 镇民把秘密带进了雾里。」
- `lastGame` JSON 损坏 → `loadLastGame()` 返回 null，封面不显示入口。
- 如果最后一刀/最后一票直接使胜负成立，仍走同一 result 渲染；猎人未开枪不进入 result。
- 「再开一局」在离线演练模式仍用 demo；Magpie 模式若连接断了，会阻止并提示。

## Open questions

- [ASSUMPTION] 不提供分享图/导出整局 JSON；本轮只做本地复盘。
- [ASSUMPTION] 不保存多局历史；只保留最近一局。

## History

- 2026-12-16: implemented.
