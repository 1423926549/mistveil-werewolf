# 终局复盘与局间留档: testing

**Updated:** 2026-12-16 · [Design](design.md) · [Implementation](implementation.md)

## Acceptance criteria

- [x] 真实 Magpie 一局结束后进入 `result` 视图：9 张底牌、时间线、AI 私语与三个操作按钮存在，无 console error。 *(browser check 2026-12-16: `e2e-07-result.png`，`view=result` `winner=wolves` `round=2`)*
- [x] 终局前的 `state` 不会因为 `finishGame` 丢失 transcript；`speeches>0`。 *(browser check 2026-12-16: transcript=23 speeches=16)*
- [x] 终局页面在 1440 宽呈现 9 张底牌，不出现角色名断行；AI 私语逐条可见。 *(browser check 2026-12-16: 截图人工目视 + e2e 截图)*
- [ ] 刷新后「上局复盘」入口可用与 `localStorage` 损坏降级未单独自动化断言。 *(not proven: 由代码路径与手测覆盖，尚未加浏览器断言)*

## Playtest checks

1. 打完一局后点「回到封面」→ 会出现「上局复盘 · 好人胜/狼人胜 · 第 N 天」；点击能打开同一终局页。
2. 终局点「再开一局」→ 新 seed 立即发牌（身份可能变化），旧 `lastGame` 被新终局覆盖。
3. 在终局底部查看「AI 镇民的私语」：应显示上一轮各 AI 的私密备忘而不是公共发言原文。

## History

- 2026-12-16: criteria written; e2e result screenshot & state assertion pass.
