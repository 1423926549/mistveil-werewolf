# 雾隐镇 — Game Design Document

**Version:** 1.0 · **Updated:** 2026-12-16 · [Features](#feature-index) · [Decisions](#decisions) · [Change log](#change-log) · [Architecture](ARCHITECTURE.md)

> **v2.0 更新：** 已升级为 Windows 桌面多人版（异地联机、6–18 人可变、每个座位独立模型 / 各自本地 Magpie、房主和好友均可补 AI）。见 [多人桌面版设计](MULTIPLAYER.md)。

## Summary

你是「雾隐镇」唯一的人类旅人，与八位由本地 Magpie AI 扮演的镇民围坐一桌：三只狼藏在九人之中。入夜后能力者行动，天亮后听发言、辨逻辑、找破绽，再投出放逐的一票。它把社交推理的完整循环做成 10–15 分钟一局的单机体验：AI 知道自己的底牌并会撒谎，也会记住上一轮的话。所有 AI 只通过本机 Magpie 网关生成，离线则可用脚本演练模式。

| | |
|---|---|
| Genre and camera | 社交推理 / 文字圆桌 · 固定俯视桌面（网页） |
| Audience | 喜欢狼人杀、社交推理与本地大模型的玩家；18+ |
| Platforms and input | 桌面与手机浏览器，鼠标/触屏/键盘 |
| Session | 一局 10–15 分钟（实测自动 95 秒打完） |
| Engine | 零构建原生 ES Modules + Node.js 本地 HTTP 服务，不使用游戏引擎 |
| Scope | MVP · 九人单机局 · 2026-12-16 |
| References | 《狼人杀》预女猎九人板子；AI 狼人杀与社交推理的「性格化 NPC」方向 |

## Pillars

1. **信息比身份更致命。** 玩家没有必胜技能，赢靠听发言、抓逻辑、用票型；所有角色能力都围绕「信息」设计。
2. **每个 AI 都在为自己的阵营下注。** AI 不只是复读机：有自己的底牌、性格、私密记忆和胜负目标，狼人会撒谎，好人会误判。
3. **一局像一部完整的夜案。** 入夜、天亮、圆桌、票型、揭晓——每个节拍都有舞台感，终局能看到所有人的底牌和 AI 的内心备忘。

## Core loop

```
入夜行动 → 天亮点名 → 依次发言 → 放逐投票 → 票型/猎人结算 → 下一夜或终局揭晓 → 再开一局
```

- **Seconds:** 听一条发言、判断一个人、在名牌上点一下。
- **Minutes:** 一次夜晚选择 → 一轮八人发言 → 一次投票 → 一条死讯或一次翻盘。
- **Session and between sessions:** 10–15 分钟一局；上一局留在封面可复盘，换底牌再开。

## Feature index

| Feature | Status | Scope | Summary | Docs |
|---|---|---|---|---|
| 九人局规则引擎 | implemented | MVP | 发牌、狼刀/查验/用药、放逐、猎人、胜负、平票边界 | [design](features/core-rules/design.md) |
| 本地 Magpie AI 玩家 | implemented | MVP | 模型发现、服务器代理、提示词、JSON 校验、记忆与兜底 | [design](features/magpie-players/design.md) |
| 圆桌舞台与完整交互 | implemented | MVP | 封面、设置、身份揭示、夜晚、发言、投票、终局、响应式 | [design](features/table-interface/design.md) |
| 终局复盘与局间留档 | implemented | MVP | 底牌揭晓、AI 私语、公开时间线、上一局复盘、再开一局 | [design](features/review-loop/design.md) |

## Milestones

1. **M1, 可玩闭环：** 九人发牌 → AI 夜晚 → 发言 → 投票 → 胜负；done when 29 条规则单测全绿且离线演练走通。
2. **M2, 真 AI 入席：** 本地 Magpie 状态/模型/聊天代理 + 六种行动提示词；done when 真实模型完整打完一局且无浏览器报错。
3. **M3, 交付：** 响应式、复盘与文档；done when 四种宽度无横向溢出，截图与测试证据归档。

## Decisions

| ID | Date | Decision | Alternatives considered | Why | Affects |
|---|---|---|---|---|---|
| D-001 | 2026-12-16 | 9 人局：3 狼人、3 平民、预言家、女巫、猎人；狼胜=屠边或绑票，好胜=全狼出局 | 12 人四神局、6 人速局 | 9 人身份完整又不冗长，10–15 分钟能走完一局 | 九人局规则引擎 |
| D-002 | 2026-12-16 | 原生 ES Modules + 零依赖 Node 本地服务 | Godot / Electron / Vite 应用 | 浏览器即开、手机可用、不需要构建，本地网关代理也最直接 | 圆桌舞台与完整交互 |
| D-003 | 2026-12-16 | 浏览器只访问同源 `/api/magpie/*`，由 `server.mjs` 转发至 `127.0.0.1:3425`；模型列表动态读取 | 页面直连 3425、写死模型、云 API | 绕开 CORS，密钥不进前端，模型随 Magpie 实际可用列表变化 | 本地 Magpie AI 玩家 |
| D-004 | 2026-12-16 | 每位 AI 仅见「公开记录 + 自己的底牌/私密信息」，每个人有独立 30 字备忘 | 传完整 state 给每个 AI、共享记忆 | 保住推理公平与狼人撒谎空间，避免串角色 | 本地 Magpie AI 玩家 |
| D-005 | 2026-12-16 | 女巫每晚最多一瓶药、可自救；猎人被毒不能开枪；平票无人出局；无警长 | 一夜双药、警长竞选、猎人被毒可开枪 | 收敛边界，传统 9 人「预女猎」直觉一致，易测 | 九人局规则引擎 |
| D-006 | 2026-12-16 | 提供离线演示模式；所有 Magpie 失败可安全兜底继续 | 连不上就只给报错页 | 演示与无网关时仍能验 UI；AI 失败也不让整局卡死 | 本地 Magpie AI 玩家 |

## Screens and flow

`封面 → 入席设置 → 身份揭示 → （夜晚 → 天亮点名 → 圆桌发言 → 放逐投票）循环 → 终局复盘 → 再开一局`

封面说明世界观与连接状态；设置选底牌偏好与模型；游戏内固定三栏为「今夜入席 / 舞台 / 夜谈手记」，任何时候可打开手记和镇规。

## Direction

- **Tone:** 月蚀、山雾、古镇 lantern 的中式怪谈；克制、悬疑，不靠血腥。
- **Art:** 生成式水墨厚涂封面 + 代码内联 SVG 线稿图标；palette 墨青 `#07110f`、月金 `#d7ad62`、朱砂 `#c95e4e`、宣纸白 `#eee4ca`；标题 Noto Serif SC。
- **Accessibility:** 文本对比 ≥4.5:1，按钮有 focus-visible，支持 prefers-reduced-motion，手机单列，关键信息不只靠颜色（同时有文字/√）。
- **Truthfulness:** 界面只呈现公开记录，AI 私语在终局才揭晓；手记明确「仅你可见」。

## Open questions

- **Assumptions to confirm:** 10–15 分钟/局与三栏信息密度是否适合手机单手；目前手机为完整单列重排。
- **Risks:** AI 可能推理跳步或人设漂移——用 JSON 约束 + 兜底，但模型质量仍依赖所选用模型；12 人扩展板本未实现。

## Change log

**1.0 (2026-12-16):** first complete version — 九人规则、本地 Magpie AI 玩家、圆桌舞台、终局复盘与测试证据。
