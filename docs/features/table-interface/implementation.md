# 圆桌舞台与完整交互: implementation

**Updated:** 2026-12-16 · [Design](design.md) · [Testing](testing.md)

## Approach

不引入前端框架或构建：`app.js` 用带转义的字符串模板渲染整个视图，一个事件委托处理所有 `data-action`。异步流程用 `await askUser(prompt)` 把玩家的点击包装成 Promise，读起来像同步脚本；`app.loading` 显示思考态，`app.prompt` 显示交互。所有样式放一个 `app.css`，用 CSS variables 做色板。

## Code map

| File / module | Role in this feature |
|---|---|
| `public/index.html` | 挂载 `#app`、`#toast-root`、预加载 hero、模块入口 |
| `public/js/app.js` → `render`, `renderLanding`, `renderSetup`, `renderGame`, `renderRoleReveal`, `renderResult` | 五个视图 |
| `renderStage`, `renderPrompt`, `renderTargetPrompt`, `renderSpeechPrompt`, `renderWitchPrompt`, `renderVoteResult`, `renderNotice` | 舞台状态与提示 |
| `renderRoster`, `renderMyCard`, `renderChronicle`, `renderModal`, `renderRulesModal`, `renderNotebookModal` | 侧栏、手记、规则 |
| `handleAction`, `askUser`, `respondPrompt`, `showToast` | 事件委托与交互 Promise |
| `public/css/app.css` | tokens、grid、三个大断点、动画；`.tone-night/.tone-dawn/.tone-day` |
| `public/js/icons.js` | 24×24 stroke SVG 图标 |

## Data and config

- `PHASE_META` 给每阶段中文 label / step / tone；`STEP_LABELS=['入夜','天明','发言','表决']`；`SPEECH_MAX=360`。
- `localStorage['mistveil.settings.v1']` 存 `{model}`；`data-view` 挂 body；`window.__MISTVEIL__.app` 供 e2e 读状态。
- `app.settings.fast` 仅供测试的倍率（默认未设）；普通模式 `pause(ms)`。

## Deviations from design

无。细节：所有文本经 `esc()` 转义；`afterRender` 把手记滚到底。

## History

- 2026-12-16: implemented.
