# 雾隐镇 · MISTVEIL

> 九位镇民，三只藏在人群里的狼。用发言、谎言与投票找出他们——或者，别被他们先找出来。

一款单机网页狼人杀：你是唯一的人类玩家，另外八位性格各异的 AI 镇民通过**本地 Magpie 网关**驱动。完整九人局（3 狼人 / 3 平民 / 预言家 / 女巫 / 猎人），有真正的夜间行动、发言、投票、猎人开枪和终局复盘。

![雾隐镇封面](screenshots/e2e-00-landing.png)

## 现在就能玩

前置：Node.js 20+，以及正在运行的 [Magpie](https://usemagpie.ai) 桌面端（默认网关 `127.0.0.1:3425`）。
**不需要安装任何运行依赖，也没有构建步骤。**

```powershell
cd D:\deepseek\default-workspace\mistveil-werewolf
npm start          # 等价于 node server.mjs
# 打开 http://127.0.0.1:4318
```

本机本次验收时，服务已经运行在 <http://127.0.0.1:4318>（若端口被占用，可设置 `PORT` 换一个）。

- 选「推门入镇」→ 选你偏好的底牌（或随机）→ 选本地模型 → 「落座，入夜」。
- 页面顶部会显示 **本地 Magpie 已连接 · N 个模型**。连不上时先确认 Magpie 正在运行，再点连接胶囊重新检测。
- 没有 Magpie 时可点「离线演练模式试玩」：用内置脚本 AI 跑通全部界面，**不代表真实 AI 体验**。

可配置的环境变量（都有可用的默认值）：

| 变量 | 默认值 | 作用 |
|---|---|---|
| `PORT` | `4318` | 本地游戏服务端口 |
| `HOST` | `127.0.0.1` | 只监听本机回环地址 |
| `MAGPIE_GATEWAY_URL` | `http://127.0.0.1:3425` | Magpie 网关地址 |
| `MAGPIE_DEFAULT_MODEL` | `auto/deepseek-v4.1-flash` | 默认推荐模型 |
| `MAGPIE_API_KEY` | 未设置 | 若网关需要鉴权，会附带 `Authorization: Bearer ...` |
| `MAGPIE_CHAT_TIMEOUT_MS` | `120000` | 单次补全等待上限 |

## 一局怎么玩

**九张底牌**：3 狼人、3 平民、1 预言家、1 女巫、1 猎人。你可以优先选一张，其余八张随机发给 AI 镇民；每人只知道自己这一张。

1. **入夜**：依次结算「狼人共同刀人 → 预言家查验 → 女巫用药」。
   - 预言家每晚查验一名存活玩家的阵营（狼人 / 好人）。
   - 女巫每晚得知狼刀落在谁身上；解药、毒药各一瓶，每晚至多使用一瓶，解药可以救自己。
   - 猎人被狼人杀害或被放逐时可开枪带走一名存活玩家（也可放弃）；被毒杀不能开枪。
2. **天亮**：公布倒牌的人（终局前不公布身份与死因）。
3. **圆桌发言**：存活者按顺序发言。AI 会结合全部公开记录、自己的底牌和私密记忆发言；狼人会撒谎、悍跳、带节奏。轮到你时可以在文本框自由输入，或「这轮先过」。
4. **放逐投票**：每人一票，投给他人或弃票，不能投自己。得票最高且唯一者被放逐；平票或全弃票无人出局。
5. **终局**：所有狼人出局 → 好人胜；所有平民出局、所有神职出局，或狼人存活数 ≥ 好人存活数（绑票）→ 狼人胜。

轮到你时，屏幕中央会出现操作提示：选人（点名字牌 → 确认）、发言（输入 → 发言完毕）、女巫用药、猎人开枪。左侧「手记」随时可看自己的私密信息与夜行记录；右上「镇规」可查完整规则；「离镇」需要确认并会放弃当前进度。

## 为什么不是「几个 AI 轮流说套话」

- **独立人格 + 跨轮记忆**：八个 AI 镇民各有姓名、职业和说话方式（律师沈砚、诗人江晚、记者顾北……）。每次行动都只凭自己的「底牌 + 私密备忘 + 公开记录」判断，并留一条 30 字内的备忘带到下一轮。
- **真实的信息边界**：给某位 AI 的提示词里只有「公开记录」与「他自己的私密信息」。其他玩家的底牌、夜间行动、私密备忘一概不进入上下文。狼人只知道狼队友和各自的公开记录；预言家只知道自己的查验结果。
- **真正的策略空间**：狼人可以在白天撒谎、冒充神职、倒钩或牺牲队友；预言家可以选择起跳时机；女巫要权衡解药和毒药；猎人最后一枪可以改变胜负。AI 的发言会回应前文、点名怀疑并影响投票。
- **完整的社交推理流程**：不只是文字聊天——有夜晚行动、天明死讯、顺序发言、票型板、猎人开枪、胜负判定和终局揭晓。平票、平安夜、自救、被毒猎人不能开枪等边界都写了规则与测试。
- **不会卡死的 AI 编排**：要求模型返回 JSON，解析失败先带错误提示重试一次，再不合格就采用与身份相符的安全兜底，保证流程继续。
- **为舞台做的界面**：月蚀水墨封面、宣纸金 × 墨青的配色、按时间线滚动且实时高亮的「夜谈手记」、票型条、底牌揭晓与赛后「AI 镇民私语」；桌面 3 栏、窄屏自动重排，实测 4 种窗口宽度无横向溢出。

## 本地 Magpie 是怎么接上的

```
浏览器(同源) ──GET /api/magpie/status──▶ server.mjs ──▶ Magpie GET /v1/models
浏览器(同源) ──POST /api/magpie/chat───▶ server.mjs ──▶ Magpie POST /v1/chat/completions
                                            │
                                            └─ 只在本机回环 127.0.0.1 上转发；密钥不暴露给页面
```

- 启动时 `GET /api/magpie/status` 探测网关根路径与 `/v1/models`，设置页下拉框里的模型全部来自返回列表；默认推荐 `auto/deepseek-v4.1-flash`，也可以换其他文本模型。
- 每条 AI 请求走同源 `POST /api/magpie/chat`，服务端限制只转发 `model / messages / temperature / max_tokens / response_format / reasoning_effort`；超时、错误统一映射。
- 所有 AI 提示词在 [`public/js/ai.js`](public/js/ai.js)：`buildPrompt(task, state, playerId)` → 解析 → `normalizeAIResponse(...)` 严格校验目标。
- 计费/额度由你自己的 Magpie 负责；本游戏不存模型密钥、不向外发请求。

详细架构见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)，设计文档见 [`docs/GDD.md`](docs/GDD.md)。

## 项目结构

```
mistveil-werewolf/
├─ server.mjs                 零依赖 Node HTTP 服务：静态文件 + Magpie 代理
├─ package.json               npm start / test / e2e
├─ public/
│  ├─ index.html              唯一页面
│  ├─ css/app.css             全部界面样式（响应式 / 减少动效）
│  ├─ js/engine.js            纯规则引擎：发牌、夜晚、发言、投票、胜负
│  ├─ js/ai.js               提示词构建、JSON 解析、输出校验、离线演示策略
│  ├─ js/app.js               视图渲染 + 异步流程控制器
│  ├─ js/icons.js             内联 SVG 图标
│  └─ assets/                 封面插画、favicon
├─ tests/
│  ├─ engine.test.mjs         规则与边界（node:test）
│  ├─ ai.test.mjs             提示词隔离、归一化、解析
│  └─ server.test.mjs         静态服务 / 状态 / 代理校验
├─ scripts/e2e.mjs            真实 Magpie + 真实浏览器完整一局验收
├─ screenshots/               e2e 与响应式截图
└─ docs/                      GDD、架构、功能设计与测试证据、美术来源
```

## 验证

```powershell
npm test                 # 29 条 node:test：规则引擎 / AI 提示词 / 本地服务
npm install              # 只有跑 e2e 需要：playwright-core（约几 MB，不参与游戏运行）
npm run e2e              # 用本地 Magpie 真实模型在无头 Chromium 打完一整局并截图
npm run responsive       # 需先 npm start；2560/1280/768/390 四档溢出扫描（读取 http://127.0.0.1:4318）
```

本次交付前的实测（2026-12-16）：

- `npm test`：**29 / 29 通过**。覆盖 9 人牌堆与偏好、夜晚狼刀 / 解药 / 毒药、被毒猎人不能开枪、猎人开枪、平票、弃票、四种胜负条件、AI 私密上下文隔离、非法行动清洗、服务端代理校验。
- 真实 Magpie 端到端：`E2E_ROLE=seer node scripts/e2e.mjs`，模型 `auto/deepseek-v4.1-flash`，**2 轮 / 16 条发言 / 9 次玩家交互 / 95 秒，终局正常，无浏览器报错**。游戏内 AI 发言与票型真实生成、互有呼应（截图：[发言](screenshots/e2e-05-speech.png)、[票型](screenshots/e2e-06-vote-result.png)、[终局](screenshots/e2e-07-result.png)）。
- 离线演练：`witch / hunter / werewolf / villager` 全部可走到终局；`seer` 也完整通过（女巫救药、狼人定刀、预言家验人、投票与终局路径均被界面点击测试）。
- 响应式：2560×1080、1280×720、768×1024、390×844 四档下 landing / setup / role / game 均无横向溢出（截图在 `screenshots/responsive-*`）。
- Magpie 网关实测模型数 25–28（取决于本机 Magpie 当前可用路由）；状态与模型列表每次启动实时读取，不写死数量。

## 已知边界

- 单人本地游戏：你 vs 8 个 AI，无联机、账号、排位、语音。
- 规则是 9 人标准「预女猎」屠边+绑票，未做警长、守卫、狼王等扩展板子。
- 浏览器端持有完整局态（本地单机推理游戏，防作弊不是目标）；AI 提示词侧则已做好隔离。
- 刷新页面不会恢复未结束的对局；已结束的上一局会留在封面「上局复盘」。
- AI 玩家可能出现推理错误或偶尔风格漂移——这是社交推理的一部分；真实质量依赖所选模型。仅 `auto/deepseek-v4.1-flash` 做了完整实测。
- 离线演练是脚本兜底，不代表 Magpie AI 的推理质量。未做音效/配乐。

## 设计文档

- [GDD 一页纸](docs/GDD.md)
- [架构](docs/ARCHITECTURE.md)
- [功能设计与验收证据](docs/GDD.md#feature-index)
- [美术来源与许可](docs/ASSET_CREDITS.md)
