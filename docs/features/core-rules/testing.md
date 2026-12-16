# 九人局规则引擎: testing

**Updated:** 2026-12-16 · [Design](design.md) · [Implementation](implementation.md)

## Acceptance criteria

- [x] 九人牌堆恰好 3 狼 / 3 民 / 1 预 / 1 女 / 1 猎，偏好牌能落到玩家手里，同 seed 可复现。 *(`tests/engine.test.mjs` › 牌堆、偏好、洗牌三则)*
- [x] 狼刀、解药、毒药、同刀同毒、被毒猎人不能开枪等夜间结算。 *(`tests/engine.test.mjs` › 夜间 5 则)*
- [x] 放逐投票：不能投自己、必须人人投票、唯一最高票放逐、平票/弃票无人出局。 *(`tests/engine.test.mjs` › 投票 3 则)*
- [x] 猎人被放逐后可开枪；四种胜负条件（全狼出局/屠民/屠神/绑票）。 *(`tests/engine.test.mjs` › 猎人、胜负)*
- [x] 完整循环：发言顺序、到点发言、票后轮次加一。 *(`tests/engine.test.mjs` › 完整循环)*
- [x] 边界：狼不能刀狼、预言家不能验自己、已出局者不能成为目标。 *(`tests/engine.test.mjs` › 边界)*

## Playtest checks

1. 选「预言家」开局 → 第一夜选一名玩家 → 看到「好人 · 金水」或「狼人 · 查杀」→ 记入手记 → 天亮点名 → 轮到你时发言并投一票。期望：每步有明确按钮，页面无报错。
2. 选「女巫」开局 → 夜里看到倒牌人，只点一次药瓶。期望：点「按兵不动」也能继续到天亮。
3. 选「狼人」开局 → 候选里不会出现狼队友；确认后轮到你时能正常发言与投票。

## History

- 2026-12-16: criteria written; `node --test` 29/29 passing, 其中本文件覆盖 14 条 engine tests。
