# 雾隐镇 · 多人桌 — Windows 桌面狼人杀

> 把朋友请上桌，也可以把空位补成 AI。九人、十二人、十八人——人数你来定。每一个 AI 的脑子，来自不同人的本地 Magpie。

**v2.0 是 Windows 桌面多人版**：异地邀请码联机、6–18 人手动设人数、每个空位都能补 AI（房主与受邀好友都能补）、每个 AI 座位可独立选不同模型，并且每个 AI 都调用提供者自己电脑上的 `127.0.0.1:3425` Magpie。

**GitHub：** [1423926549/mistveil-werewolf](https://github.com/1423926549/mistveil-werewolf) · **下载：** [v2.0.0 Release](https://github.com/1423926549/mistveil-werewolf/releases/tag/v2.0.0)（Setup / Portable 两个 .exe）

![雾隐镇多人桌](screenshots/multi-01-home.png)

## 现在怎么玩（桌面版）

### 直接运行已打好的包

| Release 资产 | 用途 |
|---|---|
| [`Mistveil-Werewolf-2.0.0-Setup-x64.exe`](https://github.com/1423926549/mistveil-werewolf/releases/download/v2.0.0/Mistveil-Werewolf-2.0.0-Setup-x64.exe) | **安装包（NSIS，推荐）**：双击安装，桌面/开始菜单「雾隐镇」 |
| [`Mistveil-Werewolf-2.0.0-Portable-x64.exe`](https://github.com/1423926549/mistveil-werewolf/releases/download/v2.0.0/Mistveil-Werewolf-2.0.0-Portable-x64.exe) | 免安装便携版：双击直接运行 |

本地构建产物在 `dist/`（`Mistveil-Werewolf-2.0.0-Setup-x64.exe`、`...Portable-x64.exe`、`win-unpacked/Mistveil Werewolf.exe`），已上传至上面的 Release 资产。

未配置代码签名证书，Windows 可能弹「已保护你的电脑」：点「更多信息 → 仍要运行」即可（这是未签名开源构建的正常提示）。首次启动前请打开 [Magpie](https://usemagpie.ai) 桌面端并登录。

### 从源码启动桌面版

```powershell
cd D:\deepseek\default-workspace\mistveil-werewolf
npm install          # 已含 Electron / electron-builder / playwright-core
npm run desktop      # 开 Windows 桌面窗口（不是浏览器标签页）
# npm run desktop:pack  → dist\win-unpacked\...
# npm run desktop:dist  → Setup 安装包 + Portable 便携版
```

也可以继续 `npm start` 用浏览器打开 <http://127.0.0.1:4318>；桌面主窗口载入的是同一套 `/multi.html` UI，而 `/` 保留上一版单机模式。

## 多人版：你要的功能如何实现

| 你的要求 | 实现 |
|---|---|
| 邀请好友 | 创建房间 → 得 6 位房间号 + 邀请文本/链接。好友打开桌面端，首页「加入房间」输码即可。 |
| 异地互联网 | 房间状态由独立 `room hub` 服务协调。所有人填同一个公网 `联机服务器` 地址；桌面端默认把房间 API 指向当前服务，可在首页右上角「联机服务器」改地址，或设置环境变量 `MISTVEIL_ROOM_SERVER_URL`。 |
| 各自电脑上的 Magpie | 每个成员只访问自己 `window.origin` 的 `/api/magpie/*` → 自己本机 `127.0.0.1:3425`。只有他补的 AI 才由他的本地 Magpie 出脑。 |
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

### 异地互联网怎么部署 room hub

**本仓库不替你租云服务器**——它给了完整的可部署服务。把同一个 `server.mjs` 跑在可被所有人访问的机器上即可：

```powershell
# 在公网服务器 / 有公网 IP 的 PC 上：
$env:HOST='0.0.0.0'; $env:PORT='8787'; node server.mjs
# 用防火墙/安全组放行 8787；正式使用建议套一层 HTTPS 反向代理
```

然后所有人桌面端首页右上「联机服务器」填 `https://你的域名` 或 `http://公网IP:8787`。桌面客户端从本机加载页面，房间 API 跨域会走服务端已开好的 CORS。角色分配、夜晚结算、投票、隐藏信息裁剪都在 hub 服务端；浏览器不直接拿别人的底牌。

> 联机服务器只保存房间内存状态（不落盘）；服务器重启房间会失效。没有账号密码，房间号 + 随机 memberToken 是入场凭证。

## 6–18 人的身份配平

- 狼人 = `max(2, floor(人数 / 3))`；6 人局神职是预言家 + 女巫，7 人起加入猎人；其余是平民。
- 9 人正好：3 狼人、3 平民、1 预言家、1 女巫、1 猎人。
- 举例：6 人 → 2 狼 / 2 民 / 预言家 / 女巫；12 人 → 4 狼 / 5 民 / 预女猎；18 人 → 6 狼 / 9 民 / 预女猎。
- 规则沿用：狼全灭好人胜；平民全灭、神职全灭或狼数 ≥ 好人数 → 狼人胜；女巫每晚最多一瓶药可自救；被毒猎人不能开枪；平票无人出局。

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

## 验证（2026-12-16）

- `npm test` → **38 / 38 通过**（原单机 29 条 + 多人 9 条；含 6–18 配平、好友补 AI、不同模型、权限、隐私视图、全 AI 终局）。
- `node scripts/e2e-multi.mjs` → **PASS**：两个独立同源服务模拟两台电脑（随机端口，共享 room hub），房主 6 人房、好友进房、**好友补 3 号 AI 并选用 `workbuddy/deepseek-v4.1-flash`**、房主补剩余 AI（`auto/deepseek-v4.1-flash`）、2 真人 + 4 AI 打完整局；最近一次 55 秒、3 轮到「好人阵营胜利」，浏览器实际请求记录到两种模型，无浏览器错误。截图 [`screenshots/multi-e2e-*.png`](screenshots/)。
- 桌面验证：Electron 45.7.0 直接启动与打包后的 `dist/win-unpacked/Mistveil Werewolf.exe` 均成功载入 `multi.html`，`window.mistveilDesktop.isDesktop=true`，本地 Magpie 28 个模型在线。
- 打包：`npm run desktop:dist` 生成 **NSIS 安装包 123.9MB** 与 **便携版 112.9MB**。
- 单机原有 `npm run e2e` 仍通过；`npm run responsive` 仍过。

## 旧版单机（仍可用）

`npm start` 打开 `/` 是上一版单机：固定 9 人，你选一张底牌、8 个 AI 用同一个本地 Magpie，完整夜间/发言/投票/终局与复盘。桌面端首页也留「单人版」入口。
它的设计与验收仍在 [`docs/GDD.md`](docs/GDD.md)、[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)、`tests/engine.test.mjs` 等文件中。

## 已知边界与提醒

- 无账号/好友列表：邀请靠房间号；成员身份是 localStorage + 随机 token。请只把房间号发给可信朋友。
- 联机服务器是内存状态，重启即失效；没做 TLS 终止/限流/防 DDoS，公网使用请放 HTTPS 反代。
- 补 AI 的玩家在自己浏览器里能拿到自己 AI 的底牌提示词（客户端调用本地 Magpie 的必然）；请把它当作熟人局/朋友局，防作弊不是目标。
- 如果某人的电脑休眠或关掉桌面端，他托管的 AI 任务会等不到结果；保持窗口开着。
- 未签名 Windows 包会有 SmartScreen 提示；可自行用证书签名后再分发。
- 只实测了 Windows x64（本机）；macOS/Linux 构建未打包验证。AI 只实测 `auto/deepseek-v4.1-flash` 与 `workbuddy/deepseek-v4.1-flash` 两个模型完成联机局。
- 单机与多人两个模式共享 `/api/magpie/*` 代理但各自逻辑分开；旧版手记/档案只在单人。

## 文档

- [多人桌设计与操作](docs/MULTIPLAYER.md)
- [架构](docs/ARCHITECTURE.md)
- [单机版 GDD](docs/GDD.md)
- [美术来源](docs/ASSET_CREDITS.md)
