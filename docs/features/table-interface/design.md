# 圆桌舞台与完整交互

**Status:** implemented · **Updated:** 2026-12-16 · [GDD](../../GDD.md) · [Implementation](implementation.md) · [Testing](testing.md)

玩家在「雾隐镇」的暗夜圆桌前完成一整局：看到自己的密函底牌、在夜里睁眼或闭眼、白天读发言、投票、看票型、走向终局。这个界面服务于「一局像一部完整的夜案」：不是表单，更像一场有鼓点、有雾、有手记的演出。

## Rules

1. 五个视图：`landing`（封面）→ `setup`（入席设置）→ `game`（圆桌三栏）→ `result`（终局）→ `landing`。`app.view` 是唯一导航状态；modal = `rules | notebook | exit` 是覆盖层。
2. 游戏内常设左栏「今夜入席」（9 个头像、编号、头衔、状态标签）、中栏「舞台」、右栏「夜谈手记」（公开事件时间线，自动滚到最新）。顶部有阶段徽章、第 N 天、四步进度、手记/镇规/离镇。
3. 交互提示 `app.prompt` 的类型：`target`（狼刀/查验/投票/猎人，点玩家牌→确认按钮）、`speech`（textarea `SPEECH_MAX=360` 字 + 计数）、`witch`（解药/毒药/不用药，毒药二级选人）、`inspection`（查验结果）、`notice`（天亮点名/猎人结果）、`voteResult`（票型条）。每个提示用 Promise 等待玩家，完成后才推进状态机。
4. 身份揭示 `role-reveal` 为模态卡片：身份 icon、角色名、阵营、描述、三条规则提示、确认「收好身份，入夜」；玩家随时可在左下角「你的底牌」或「手记」再看。
5. 视觉系统：墨青 `#07110f` 背景、月金 `#d7ad62`、朱砂 `#c95e4e`、宣纸 `#eee4ca`；标题用本机 Noto Serif SC；封面水墨插画，其余图标/纹理为内联 SVG 与 CSS，不引外网资源。
6. 响应式：>1320 三栏；≤1120 手记落下；≤820 舞台优先、名册变 3 列网格；≤620 单列/更小字号。所有目标点 ≥44px 的按钮为主。
7. 无障碍：`focus-visible` 金描边、aria-label/aria-pressed、live region、`prefers-reduced-motion` 时关闭动画；弹窗 `role=dialog aria-modal` 并给游戏壳 `inert`。

## Numbers

| Name | Value | Unit | What to watch in playtests |
|---|---|---|---|
| 参考桌面 | 1440×900 | px | 三栏刚好一屏；舞台高 `calc(100svh - 128px)` |
| 必测宽度 | 2560 / 1280 / 768 / 390 | px | 四个宽度 `scrollWidth==clientWidth` |
| 字体 | 标题 Noto Serif SC，正文 Noto Sans SC | family | 无字体时回退系统中文衬线/无衬线 |
| 发言字数 | 0–360 | 字 | 超出被 maxlength 截断但不丢字 |
| 阶段 | 入夜 / 天明 / 发言 / 表决 | 步 | 顶部 progress 是否始终 4 步内 |

## Edge cases

- 快速连点确认：第一次 respondPrompt 后 prompt 已清空，第二次无 Promise 可解；不会重复推进。
- 弹窗打开时底层 `inert`，Esc 可关；焦点落到关闭按钮（data-autofocus）。
- 页面变窄：三栏通过 CSS 重新排序，聊天手记放到舞台之后，不需要 JS resize 监听。
- `prefers-reduced-motion`：关闭转场/漂浮动画；`prefers-color-scheme` 不切（深色是主题）。
- 刷新未结束时局：不保留（README 已知边界）；已结束上一局可从封面复盘。

## Open questions

- [ASSUMPTION] 手机端采用完整单列重排而非独立「lite」界面；实测 390×844 无横向溢出。
- [ASSUMPTION] 只做了朱砂/月金暗色；没有浅色主题。未做音效。

## History

- 2026-12-16: implemented.
