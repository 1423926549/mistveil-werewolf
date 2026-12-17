# 雾隐镇 · 多人桌 v2.2.1

打包调整：**只保留 NSIS 安装包，不再提供便携版。**

## 下载

- `Mistveil-Werewolf-2.2.1-Setup-x64.exe`（NSIS 安装包，唯一分发版）

SHA-256：`AC7971C956AECA376F06FC61F47F0A5ABEABB89E7A4091A94FA59DADD0F4C61F`

`package.json` 已改为 `electron-builder --win nsis`，win target 只有 `nsis`，并删除便携版配置；旧 Release 的 Portable 资产已撤下。

功能与 v2.2.0 相同：整盘记录导出、公网联机、每人独立 Magpie 地址。

安装：双击 Setup → 按向导选择安装目录 → 桌面/开始菜单「雾隐镇」。未签名构建可能弹 SmartScreen，选择「更多信息 → 仍要运行」。先打开本地 Magpie。
