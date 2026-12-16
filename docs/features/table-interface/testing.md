# 圆桌舞台与完整交互: testing

**Updated:** 2026-12-16 · [Design](design.md) · [Implementation](implementation.md)

## Acceptance criteria

- [x] 真实浏览器走完：封面 → 设置 → 身份揭示 → 预言家夜晚选人 → 查验结果 → 发言 → 投票 → 终局 → 截图。 *(browser check 2026-12-16: headless Chromium 1440×900，`E2E_ROLE=seer node scripts/e2e.mjs` PASS 95s)*
- [x] 离线演练四条身份路径（witch/hunter/werewolf/villager）可到终局；女巫夜间 prompt 与狼人定刀 prompt 可见可点。 *(browser check 2026-12-16: 无头 Chromium，demo 模式)*
- [x] 四档宽度 landing/setup/role/game 无横向溢出：2560×1080、1280×720、768×1024、390×844。 *(browser check 2026-12-16: `scripts/responsive-sweep.mjs` → 0 overflow；截图 `screenshots/responsive-*`)*
- [x] 浏览器无 pageerror / console error（真实 e2e 与响应式 sweep）。 *(browser check 2026-12-16: 错误数组为空)*
- [ ] 真机触屏、键盘 Tab 顺序与屏幕阅读器没有人工走查。 *(not proven: 仅无头浏览器 DOM/视口检查)*

## Playtest checks

1. 打开 390×844：封面按钮应换行但完整；设置里 6 张底牌卡为单列；进入游戏主体先显示舞台，向下滚是名册与手记。
2. 任意时刻点「手记」：弹窗只显示你的底牌、夜行记录与药/查验；点「离镇」→ 确认后回封面。
3. 点 speaker 发言时，手记应自动滚到最新一条；顶部「3 发言」徽章高亮。

## History

- 2026-12-16: criteria written; real e2e + responsive sweep + demo roles.
