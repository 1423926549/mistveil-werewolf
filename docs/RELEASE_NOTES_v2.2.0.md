# 雾隐镇 · 多人桌 v2.2.0

**新增：整盘记录导出。** 终局页「导出整盘记录」可下载 Markdown、JSON，或复制 Markdown。

## 下载

- `Mistveil-Werewolf-2.2.0-Setup-x64.exe`（NSIS 安装包，推荐）
- `Mistveil-Werewolf-2.2.0-Portable-x64.exe`（免安装便携版）

SHA-256：

- Setup: `33FBA2E5369E92FB48C4DC43833AC9A69AE16ECA1211B2693AA43A28F3229530`
- Portable: `F24168D125D9F43883CD9CCFCE8F2E81676B5FDE0A4FE3B59173B160E0ED772B`

## v2.2.0 更新

- 终局页新增按钮 **导出整盘记录**：弹窗内可看到记录预览，并下载 **Markdown (.md)**、**JSON (.json)**，或「复制 Markdown」。
- 导出内容：
  - 房间信息、人数、房主、结束轮次、胜方与原因、导出时间；
  - 全桌座次与底牌（真人 / AI、角色、阵营、AI 模型与提供者、离场轮次与死因）；
  - 逐轮记录：每夜狼人提名（含理由）/ 刀口 / 预言家查验 / 女巫解药或毒药 / 天亮死讯与死因；
  - 每一天发言顺序、全部发言原文、完整放逐票型与计票、猎人技能；
  - 终局时每位 AI 的私语（aiMemory）。
- 只有已结束的对局可导出；未终局时服务端不会下发夜行动记录。
- 新增 `public/js/game-record.js`（纯函数生成结构化记录和 Markdown）以及 5 条导出测试。
- 公网 hub 与 Windows 安装包已同步至 v2.2.0。

## 使用

打完一局 → 终局页 →「导出整盘记录」→ 选「下载 Markdown」「下载 JSON」或「复制 Markdown」。
文件名：`mistveil-<房间号>-record.md` / `.json`。

## 验证

- `npm test` → 43/43（原 38 + 5 条导出）。
- 真实双客户端联机 E2E → PASS，并在终局页实际点击导出、收到两个浏览器下载文件：
  Markdown 2088 字，JSON 8384 字节、2 轮、6 座，含第 1 夜狼人提名/刀口/预言家查验/女巫用药。

照旧：未签名构建可能有 SmartScreen 提示；先打开本地 Magpie。默认公网联机地址 `https://xiaolihua.xyz/werewolf`。
