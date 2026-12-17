# 雾隐镇 · 多人桌 — Windows 桌面狼人杀

> 把朋友请上桌，也可以把空位补成 AI。九人、十二人、十八人——人数你来定。每一个 AI 的脑子，来自不同人的本地 Magpie。

**v2.3 是 Windows 桌面多人版**：异地邀请码联机、6–18 人手动设人数、每个空位都能补 AI（房主与受邀好友都能补）、每个 AI 座位可独立选不同模型，并且每个 AI 都调用提供者自己电脑上的 `127.0.0.1:3425` Magpie。

**GitHub：** [1423926549/mistveil-werewolf](https://github.com/1423926549/mistveil-werewolf) · **下载：** [v2.3.0 Release](https://github.com/1423926549/mistveil-werewolf/releases/tag/v2.3.0)（仅 NSIS 安装包）

**v2.1 更新（2026-12-17）：** 公网联机服务器已部署：`https://xiaolihua.xyz/werewolf`（桌面端新装默认就用它）。可在首页右上/大厅「我的 Magpie 地址」为每个成员单独设置不同的 Magpie 网关；旧「单人版」入口已移除——联机房里只有你一个人，就是单人模式。

**v2.2 更新（2026-12-17）：** 终局页新增「导出整盘记录」：可下载 Markdown 可读版、JSON 完整数据或复制 Markdown。记录含全部座次与底牌、每夜狼人提名/刀口/预言家查验/女巫用药/死亡原因、逐条发言、完整票型、猎人技能与 AI 私语。

**v2.3 更新（2026-12-17）：** 平衡修复——多人桌默认改为「屠城」：只有所有好人出局，狼人才获胜（取消偏狼的屠边/绑票）。同时强化 AI 好人的归票提示（预言家尽早起跳、好人集中归票最可疑的狼人）。旧规则可用 `new RoomHub({winRule:"classic"})` 切回。

![雾隐镇多人桌](screenshots/multi-01-home.png)

## 现在怎么玩（桌面版）

### 直接运行已打好的包

| Release 资产 | 用途 |
|---|---|
| [`Mistveil-Werewolf-2.3.0-Setup-x64.exe`](https://github.com/1423926549/mistveil-werewolf/releases/download/v2.3.0/Mistveil-Werewolf-2.3.0-Setup-x64.exe) | **安装包（NSIS，唯一分发版）**：双击安装，桌面/开始菜单「雾隐镇」 |

本地构建产物在 `dist/`（`Mistveil-Werewolf-2.3.0-Setup-x64.exe`、`win-unpacked/Mistveil Werewolf.exe`），已上传至上面的 Release 资产。便携版已取消。

未配置代码签名证书，Windows 可能弹「已保护你的电脑」：点「更多信息 → 仍要运行」即可（这是未签名开源构建的正常提示）。首次启动前请打开 [Magpie](https://usemagpie.ai) 桌面端并登录。

### 从源码启动桌面版

```powershell
cd D:\deepseek\default-workspace\mistveil-werewolf
npm install          # 已含 Electron / electron-builder / playwright-core
npm run desktop      # 开 Windows 桌面窗口（不是浏览器标签页）
# npm run desktop:pack  → dist\win-unpacked\...
# npm run desktop:dist  → 只生成 NSIS 安装包
```

也可以 `npm start` 用浏览器打开 <http://127.0.0.1:4318>：现在 `/` 直接就是多人桌（旧单人入口已移除）；桌面主窗口载入的是同一套 `/multi.html` UI。

## 多人版：你要的功能如何实现

| 你的要求 | 实现 |
|---|---|
| 邀请好友 | 创建房间 → 得 6 位房间号 + 邀请文本/链接。好友打开桌面端，首页「加入房间」输码即可。 |
| 异地互联网 | 房间状态由独立 `room hub` 服务协调。已部署公网地址 **`https://xiaolihua.xyz/werewolf`**；桌面端默认指向它，可在首页右上角「联机服务器」改地址，或设 `MISTVEIL_ROOM_SERVER_URL`。 |
| 各自电脑上的 Magpie | 每个成员的浏览器只访问自己这台电脑的本地代理 `/api/magpie/*`，再由它连各自设置的 Magpie 地址。只有他补的 AI 才由他的本地 Magpie 出脑。 |
| 每人不同 Magpie 地址 | 首页本地 Magpie 状态胶囊或大厅「改我的 Magpie 地址」可填自己的地址（http://127.0.0.1:3425、http://192.168.x.x:3425 等，支持本机/局域网）；只存本机 localStorage，不影响其他成员。 |
| 导出整盘记录 | 终局页「导出整盘记录」→ 下载 Markdown (.md) / JSON (.json) 或复制 Markdown；包含底牌、逐轮夜行动、全部发言、票型、猎人技能、AI 私语。 |
| 手动设人数 | 房主在大厅用 −/+ 在 **6–18** 人之间调整；人数变化自动配平狼/民/神（9 人仍是 3 狼 3 民 预女猎）。 |
| 手动补 AI | 任何空位有「补 AI」；点开选自己本地 Magpie 的模型。房主和受邀好友都能点。也可以「一键补满空位（用我的 Magpie）」。 |
| 不同 AI 用不同 AI | 每个 AI 座位独立存 `modelId`；同一桌可混用例如 `auto/deepseek-v4.1-flash` 与 `workbuddy/deepseek-v4.1-flash`。座位上会写明模型与人。 |
| 全部设人机 | 房主可点「全桌设为 AI（观战）」：真人席位转为 AI、真人转观战，原有 AI 的模型保留。也可自己「离席」后叫人一键补满。 |
| 好友也能添加 AI | 服务端权限只把「调人数 / 开始 / 全设 AI / 再来一局」留给房主；**任何已入房成员都能补 AI、占座、改自己/自家 AI 的模型**。 |

### 电话式快速流程

1. **房主**：桌面端首页填称呼 → 选人数 →「创建房间」（默认坐 1 号）。
2. 点右上「邀请好友」复制房间号（`ABC123`）。
3. **好友**：打开自己的桌面端 →「加入房间」→ 输入房间号 → 自动坐最低空位。
4. 空位点「补 AI」，各自用各自的本地 Magpie 模型；或房主一键补。
5. 满员后房主点「开始游戏」。夜晚谁收到任务谁行动；AI 任务自动由提供者客户端调用本地 Magpie；整局流到终局，所有人看各自的底牌揭晓。
6. 终局房主可「再来一局」/「回到大厅」改人数、换模型、补位。

### 公网联机服务器（已部署）

**公网地址：** `https://xiaolihua.xyz/werewolf`（服务器 `8.136.147.17` 的 nginx HTTPS 反代 → 本机 `127.0.0.1:8787` 的 systemd 服务 `mistveil-room-hub`）。桌面端新装默认就用这个地址；也可以自己「联机服务器」改成别的。

自己再部署：把 `server.mjs` + `src` + `public` 放到公网机器，`HOST=127.0.0.1 PORT=8787 node server.mjs`，nginx 把 `/werewolf/` 反代到 `http://127.0.0.1:8787/`。角色分配、夜晚结算、投票、隐藏信息裁剪都在 hub 服务端；浏览器不直接拿别人的底牌。

> 联机服务器只保存房间内存状态（不落盘）；服务器重启房间会失效。没有账号密码，房间号 + 随机 memberToken 是入场凭证。

## 6–18 人的身份配平

- 狼人 = `max(2, floor(人数 / 3))`；6 人局神职是预言家 + 女巫，7 人起加入猎人；其余是平民。
- 9 人正好：3 狼人、3 平民、1 预言家、1 女巫、1 猎人。
- 举例：6 人 → 2 狼 / 2 民 / 预言家 / 女巫；12 人 → 4 狼 / 5 民 / 预女猎；18 人 → 6 狼 / 9 民 / 预女猎。
- v2.3 起多人桌默认采用**屠城**规则：狼全灭 → 好人胜；**所有好人出局**才狼人胜（已取消屠边/绑票，好人误投一次也能翻盘）。女巫每晚最多一瓶药可自救；被毒猎人不能开枪；平票无人出局。

## 隐藏信息与服务器权威

- `src/room-hub.mjs` 保存**完整**房间状态。每个玩家的 `/api/rooms/state` 是**按席位裁剪的 view**：只公开时间线 / 座位状态；`privateSeats` 只含「你的真人席 + 你补的 AI」。其他玩家和 AI 的底牌、查验、药水、任务不出现在你的响应里。
- 任务按座位发给其所有者：`wolf / seer / witch / speech / vote / hunter` 六类；任何成员只能提交自己所有席位的任务，服务端重新用 `normalizeAIResponse` 验合法性。
- `/api/rooms/*`：`POST /api/rooms`、`GET /api/rooms/preview?code=`、`POST /api/rooms/join`、`GET /api/rooms/state`、`POST /api/rooms/command`（`claimSeat / leaveSeat / addAI / updateAI / removeAI / fillAI / makeAllAI / setSeatCount / startGame / action / rematch / reopenLobby`）。
- 详细设计/API 见 [`docs/MULTIPLAYER.md`](docs/MULTIPLAYER.md) 与 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 桌面端结构

```
electron/main.cjs        Electron 主进程：随机回环端口拉 server.mjs→BrowserWindow 载入 /multi.html
electron/preload.cjs     暴露只读的 mistveilDesktop 标记与 MISTVEIL_ROOM_SERVER_URL
public/multi.html        多人桌面主页面
public/js/multi-app.js   大厅 + 对局 UI 控制器 + 本机 Magpie 自动代打
public/js/multi-ai.js    把「我的席位视图」适配旧提示词/校验管线
public/js/multi-config.js 6–18 人身份配平 + 18 位 AI 镇民
public/css/multi.css     多人版所有样式（复用 app.css token）
src/room-hub.mjs         服务端权威房间/座位/任务/隐私视图
scripts/e2e-multi.mjs    两个“电脑”+两个浏览器上下文的真实联机 E2E
tests/multi.test.mjs     9 条多人服务端测试（人数、权限、信息隔离、全人机）
```

## 验证（2026-12-17）

- `npm test` → **44 / 44 通过**（原单机 29 条 + 多人 10 条 + 整盘记录 5 条；含 6–18 配平、好友补 AI、不同模型、权限、隐私视图、全 AI 终局、导出格式）。
- **v2.3 平衡修复**：旧「屠边+绑票」300 局随机策略狼胜 280 局（93.7%）→ 默认改「屠城」并强化好人 AI 提示；详见 [v2.3.0 Release Notes](docs/RELEASE_NOTES_v2.3.0.md)。
- `node scripts/e2e-multi.mjs` → **PASS**：两个独立同源服务模拟两台电脑（随机端口，共享 room hub），房主 6 人房、好友进房、**好友补 3 号 AI 并选用 `workbuddy/deepseek-v4.1-flash`**、房主补剩余 AI（`auto/deepseek-v4.1-flash`）、2 真人 + 4 AI 打完整局（多次 PASS，55–88 秒、2–3 轮）；浏览器实际请求记录到两种模型，无浏览器错误。截图 [`screenshots/multi-e2e-*.png`](screenshots/)。
- 整盘记录导出：真实 E2E 终局点击「导出整盘记录」→ 收到浏览器下载：Markdown 2088 字（60 行）、JSON 8384 字节（2 轮、6 座）；含第 1 夜狼人提名/刀口/预言家查验/女巫用药与 AI 私语；5 条导出单测另证。
- 桌面验证：Electron 45.7.0 直接启动与打包后的 `dist/win-unpacked/Mistveil Werewolf.exe` 均成功载入 `multi.html`，`window.mistveilDesktop.isDesktop=true`，本地 Magpie 28 个模型在线。
- 打包：`npm run desktop:dist` 只生成 **NSIS 安装包**（v2.3.0，约 123.9MB）；已取消便携版，GitHub 旧 Release 的 Portable 资产也已删除。
- 公网验证：`https://xiaolihua.xyz/werewolf/api/health` → 200 JSON；用 Chromium 打开 `/werewolf/multi.html` 创建房间成功（`U9WGAX`），CSS/JS 正常加载。
- 每人 Magpie 地址：本地浏览器点本地 Magpie 状态 → 打开设置 → 填 `127.0.0.1:3425` 在线（28 模型）、填坏端口显示离线；服务器仅允许本机/局域网网关（公网地址 400）；实际 `?gateway=` 与聊天 body `gateway` 已用来选择网关。

## 单人模式

**已移除独立单人入口。** `npm start` 的 `/` 现在直接打开多人桌；联机房中只有你一个人时，就直接是单人模式（自己入座 / 自己补 AI）。旧单机页面文件仅作历史存档，不再从页面或服务入口暴露。

## 已知边界与提醒

- 无账号/好友列表：邀请靠房间号；成员身份是 localStorage + 随机 token。请只把房间号发给可信朋友。
- 联机服务器是内存状态，重启即失效；没做 TLS 终止/限流/防 DDoS，公网使用请放 HTTPS 反代。
- 补 AI 的玩家在自己浏览器里能拿到自己 AI 的底牌提示词（客户端调用本地 Magpie 的必然）；请把它当作熟人局/朋友局，防作弊不是目标。
- 如果某人的电脑休眠或关掉桌面端，他托管的 AI 任务会等不到结果；保持窗口开着。
- 未签名 Windows 包会有 SmartScreen 提示；可自行用证书签名后再分发。
- 只实测了 Windows x64（本机）；macOS/Linux 构建未打包验证。AI 只实测 `auto/deepseek-v4.1-flash` 与 `workbuddy/deepseek-v4.1-flash` 两个模型完成联机局。
- 旧单机页面仅留作历史源码；不再有 UI 入口或路由。

## 文档

- [多人桌设计与操作](docs/MULTIPLAYER.md)
- [架构](docs/ARCHITECTURE.md)
- [单机版 GDD](docs/GDD.md)
- [美术来源](docs/ASSET_CREDITS.md)
