# 终局复盘与局间留档: implementation

**Updated:** 2026-12-16 · [Design](design.md) · [Testing](testing.md)

## Approach

不引入新存储：把已结束的 `game` 直接 JSON 序列化写入 `localStorage`。终局页复用 `renderChronicle(g)` 渲染公开时间线，底牌卡直接从 `g.players.role` 读（只有此时才展示）。「AI 私语」读 `g.aiMemory` 的最后一句；不重放请求。

## Code map

| File / module | Role in this feature |
|---|---|
| `app.js` → `finishGame`, `saveLastGame`, `loadLastGame`, `renderResult` | 终局渲染、存档 |
| `app.js` → `handleAction('rematch'/'go-setup'/'go-landing'/'open-last-result')` | 终局后再开 / 换身份 / 回封面 / 上局复盘 |
| `app.js` → `renderChronicle` | 终局页与右栏共用的公开时间线 |
| `localStorage['mistveil.lastgame.v1']` | 最近一局快照（版本 1） |

## Data and config

- 存档 = `JSON.parse(JSON.stringify(game))`：`players / transcript / aiMemory / winner / round / seed / config`。
- `loadLastGame` 只接受有 `winner` 且 `players` 为数组的对象。
- 角色/胜负/理由都从 state 读；没有硬编码胜场。

## Deviations from design

无。

## History

- 2026-12-16: implemented.
