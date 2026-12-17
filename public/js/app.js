/**
 * 雾隐镇 · 前端控制器
 *
 * 纯原生 ES Modules，无构建步骤。ui 渲染为字符串模板 + 事件委托；
 * 游戏规则交给 engine.js，AI 提示词交给 ai.js。
 */

import * as E from './engine.js';
import {
  buildPrompt,
  parseAIJson,
  normalizeAIResponse,
  setAIMemory,
  demoAIResponse,
} from './ai.js';
import { icon, roleIcon } from './icons.js';

const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
const LS_SETTINGS = 'mistveil.settings.v1';
const LS_LAST = 'mistveil.lastgame.v1';
const SPEECH_MAX = 360;

const RANDOM_OPTION = {
  id: 'random',
  name: '命运盲盒',
  title: '随机身份',
  color: '#d7b26d',
  short: '把底牌交给命运。也许是神职，也许是平民——也可能，是狼。',
};

const PHASE_META = {
  roleReveal: { label: '身份揭晓', step: -1, tone: 'night' },
  night: { label: '入夜', step: 0, tone: 'night' },
  dawn: { label: '天亮', step: 1, tone: 'dawn' },
  speeches: { label: '圆桌发言', step: 2, tone: 'day' },
  vote: { label: '放逐投票', step: 3, tone: 'day' },
  voteResult: { label: '票型揭晓', step: 3, tone: 'day' },
  over: { label: '终局', step: 4, tone: 'dawn' },
};

const STEP_LABELS = ['入夜', '天明', '发言', '表决'];

let app = {
  view: 'landing',
  status: null,
  statusLoading: true,
  settings: loadSettings(),
  setup: { rolePref: 'random', model: '' },
  game: null,
  prompt: null,
  promptResolve: null,
  selected: null,
  witchPoison: false,
  speechDraft: '',
  loading: null,
  modal: null,
  showRoleReveal: false,
  lastGame: loadLastGame(),
  fatal: null,
  runId: 0,
  lastView: '',
};

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}');
    return { model: typeof raw.model === 'string' ? raw.model : null };
  } catch {
    return { model: null };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(app.settings));
  } catch {
    /* localStorage 不可用时静默跳过 */
  }
}

function loadLastGame() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_LAST) || 'null');
    return raw && raw.winner && Array.isArray(raw.players) ? raw : null;
  } catch {
    return null;
  }
}

function saveLastGame(game) {
  try {
    const copy = JSON.parse(JSON.stringify(game));
    app.lastGame = copy;
    localStorage.setItem(LS_LAST, JSON.stringify(copy));
  } catch {
    /* 隐私模式等场景下忽略 */
  }
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pause = (ms) => sleep(app.settings.fast ? ms * 0.35 : ms);
const randomOf = (arr) => (arr.length ? arr[Math.floor(Math.random() * arr.length)] : null);

function playerName(p) {
  return p.isHuman ? '你' : p.name;
}

function seatName(state, id) {
  const p = E.getPlayer(state, id);
  return `${id}号 ${p.isHuman ? '你' : p.name}`;
}

function avatarHtml(p, size = 'md') {
  return `<span class="avatar avatar-${size} seat-tone-${p.id}" aria-hidden="true"><span>${esc(p.isHuman ? '你' : Array.from(p.name)[0])}</span></span>`;
}

function brandBlock(action = '') {
  const inner = `<span class="brand-seal" aria-hidden="true">狼</span><span class="brand-words"><b>雾隐镇</b><small>MISTVEIL</small></span>`;
  return action
    ? `<button type="button" class="brand" data-action="${action}" aria-label="回到雾隐镇封面">${inner}</button>`
    : `<div class="brand">${inner}</div>`;
}

function connectionPill() {
  const s = app.status;
  if (!s) {
    return `<button type="button" class="connection-pill is-idle" data-action="refresh-status"><span class="status-dot"></span><span>寻找本地 Magpie…</span></button>`;
  }
  if (s.online) {
    return `<button type="button" class="connection-pill is-online" data-action="refresh-status" title="点击重新检测"><span class="status-dot"></span><span>本地 Magpie 已连接 · ${s.modelCount} 个模型</span>${icon('refresh')}</button>`;
  }
  return `<button type="button" class="connection-pill is-offline" data-action="refresh-status" title="点击重新检测"><span class="status-dot"></span><span>本地 Magpie 未连接 · 点击检测</span>${icon('refresh')}</button>`;
}

function updateDocument() {
  let title = '雾隐镇 · 九人狼人杀';
  if (app.view === 'setup') title = '入席之前 · 雾隐镇';
  if (app.view === 'game' && app.game) title = `第 ${app.game.round} 天 · ${PHASE_META[app.game.phase]?.label ?? ''} · 雾隐镇`;
  if (app.view === 'result') title = '终局 · 雾隐镇';
  document.title = title;
  document.body.dataset.view = app.view;
}

function render() {
  updateDocument();
  if (app.view === 'landing') appEl.innerHTML = renderLanding();
  else if (app.view === 'setup') appEl.innerHTML = renderSetup();
  else if (app.view === 'game') appEl.innerHTML = app.fatal ? renderFatal() : renderGame();
  else if (app.view === 'result') appEl.innerHTML = renderResult();
  else appEl.innerHTML = renderLanding();
  afterRender();
}

function afterRender() {
  if (app.view === 'game' && !app.fatal) {
    const c = document.getElementById('chronicle');
    if (c) c.scrollTop = c.scrollHeight;
    const modal = document.querySelector('.modal-backdrop');
    if (modal) {
      appEl.querySelector('.game-shell')?.setAttribute('inert', '');
      const focusable = modal.querySelector('[data-autofocus]') || modal.querySelector('button');
      focusable?.focus({ preventScroll: true });
    }
  }
  if (app.view !== app.lastView) {
    app.lastView = app.view;
    window.scrollTo(0, 0);
  }
}

/* ─────────────────────────────  封面  ───────────────────────────── */

function renderLanding() {
  const last = app.lastGame;
  const lastLine = last
    ? `<button type="button" class="last-game-link" data-action="open-last-result">${icon('scroll')} 上局复盘 · ${last.winner.side === 'good' ? '好人胜' : '狼人胜'} · 第 ${last.round} 天</button>`
    : '';
  return `
  <div class="view landing">
    <div class="landing-art" aria-hidden="true"></div>
    <div class="landing-veil" aria-hidden="true"></div>
    <header class="landing-nav">
      ${brandBlock()}
      <nav class="nav-links" aria-label="主导航">
        <a class="nav-link" href="/multi.html">← 多人桌</a>
        <button type="button" class="nav-link" data-action="open-rules">镇规</button>
        <button type="button" class="nav-link" data-action="refresh-status">AI 连接</button>
      </nav>
    </header>
    <main id="main-content" class="landing-main">
      <section class="hero-copy" aria-labelledby="hero-title">
        <p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>九人暗夜局 · 本地 AI 入席</p>
        <h1 class="hero-title" id="hero-title" aria-label="雾隐镇"><span>雾</span><span>隐</span><span>镇</span></h1>
        <p class="hero-en">MISTVEIL <i>·</i> A WEREWOLF TALE</p>
        <p class="hero-lede">月蚀之夜，九位镇民中混进了三只狼。<br>用发言、谎言与投票找出他们——<br>或者，别被他们先找出来。</p>
        <div class="hero-actions">
          <button type="button" class="btn btn-gold btn-lg" data-action="go-setup">推门入镇 ${icon('arrow-right')}</button>
          <button type="button" class="btn btn-ghost btn-lg" data-action="open-rules">先读镇规</button>
        </div>
        <div class="hero-meta">
          ${connectionPill()}
          <span class="hero-meta-item">${icon('users')} 9 人局</span>
          <span class="hero-meta-item">${icon('clock')} 约 10–15 分钟</span>
        </div>
        ${lastLine}
      </section>
      <aside class="hero-aside" aria-hidden="true">
        <span class="hero-vertical">月蚀之夜 · 雾锁孤镇</span>
        <div class="hero-stamp">
          <span>九</span><span>人</span><span>局</span>
          <small>仅此一桌</small>
        </div>
      </aside>
    </main>
    <footer class="landing-foot">
      <span>九人局 · 三狼 · 三民 · 预言家 / 女巫 / 猎人</span>
      <span class="foot-brand">LOCAL MAGPIE × HUMAN PLAYER</span>
    </footer>
  </div>`;
}

/* ─────────────────────────────  设置  ───────────────────────────── */

function roleOptionData(id) {
  if (id === 'random') return RANDOM_OPTION;
  const def = E.ROLE_DEFS[id];
  return { id, name: def.name, title: def.title, color: def.color, short: def.short, camp: def.campName };
}

function renderRoleOptions() {
  const order = ['random', 'werewolf', 'seer', 'witch', 'hunter', 'villager'];
  return order
    .map((id) => {
      const d = roleOptionData(id);
      const selected = app.setup.rolePref === id;
      const count = id === 'random' ? '顺其自然' : `${E.ROLE_COUNTS[id] ?? 1} 席`;
      return `<button type="button" class="role-option role-${id} ${selected ? 'is-selected' : ''}" data-action="pick-role" data-role="${id}" aria-pressed="${selected}" style="--role-color:${d.color}">
        <span class="role-option-ico">${roleIcon(id === 'random' ? 'dice' : id)}</span>
        <span class="role-option-copy">
          <span class="role-option-top"><b>${esc(d.name)}</b><em>${esc(count)}</em></span>
          <span class="role-option-title">${esc(d.title)}</span>
          <span class="role-option-desc">${esc(d.short)}</span>
        </span>
        <span class="role-check">${icon('check')}</span>
      </button>`;
    })
    .join('');
}

function sortedModels() {
  const models = [...(app.status?.models || [])];
  const rec = app.status?.recommended;
  return models.sort((a, b) => Number(b.id === rec) - Number(a.id === rec));
}

function renderModelSelect() {
  const models = sortedModels();
  if (!models.length) return `<select id="model-select" class="select" disabled aria-label="主脑模型"><option>未发现可用模型</option></select>`;
  const current = app.setup.model || app.settings.model || app.status?.recommended || models[0].id;
  return `<select id="model-select" class="select" aria-label="主脑模型">${models
    .map((m) => {
      const suffix = m.id === app.status?.recommended ? ' · 推荐' : '';
      return `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.display_name)}${suffix} — ${esc(m.id)}</option>`;
    })
    .join('')}</select>`;
}

function renderSetup() {
  const s = app.status;
  const online = Boolean(s?.online);
  const aiSeats = E.SEATS.filter((p) => p.id !== 1)
    .map((p) => `<li title="${esc(p.title)} · ${esc(p.persona)}">${avatarHtml({ ...p, isHuman: false }, 'sm')}<span>${esc(p.name)}</span><small>${esc(p.title)}</small></li>`)
    .join('');
  const aiBlock = online
    ? `<div class="ai-status is-online"><span class="status-dot"></span><div><span class="ai-status-kicker">本地网关已响应</span><strong>Magpie ${esc(s.gateway?.version ?? '')} · ${s.modelCount} 个模型就绪</strong></div><span class="ai-latency">${s.latencyMs} ms</span></div>
       <label class="field-label" for="model-select">主脑模型 <span>每位 AI 镇民的发言、投票与夜行都由它生成</span></label>
       ${renderModelSelect()}
       <p class="field-help">${icon('info')} 只连接本机 <code>127.0.0.1:3425</code> 的 Magpie 网关。换模型不影响本局规则。</p>`
    : `<div class="ai-status is-offline"><span class="status-dot"></span><div><span class="ai-status-kicker">还没有听见回音</span><strong>本地 Magpie 未连接</strong></div><button type="button" class="text-btn" data-action="refresh-status">重新检测 ${icon('refresh')}</button></div>
       <p class="field-help">${icon('info')} 请先打开 Magpie 桌面端。${s?.error ? ` <span class="tech-note">${esc(s.error)}</span>` : ''}</p>`;
  const canStart = online && Boolean(app.setup.model || app.status?.recommended);
  return `
  <div class="view setup">
    <div class="setup-glow" aria-hidden="true"></div>
    <header class="shell-nav">
      ${brandBlock('go-landing')}
      <a class="nav-link" href="/multi.html">${icon('users')} 回到多人桌</a>
      <button type="button" class="nav-link" data-action="go-landing">${icon('arrow-left')} 回到封面</button>
    </header>
    <main id="main-content" class="setup-main">
      <header class="setup-heading">
        <p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>入席之前</p>
        <h1>今夜，<em>你是谁？</em></h1>
        <p>九人围坐，三只狼藏在其中。先选一张底牌，再把本地 Magpie 请上桌。</p>
      </header>
      <div class="setup-grid">
        <section class="panel setup-roles" aria-labelledby="roles-title">
          <div class="panel-head"><span class="kicker">01 / 你的底牌</span><h2 id="roles-title">挑一个身份，或让命运发牌</h2></div>
          <div class="role-grid">${renderRoleOptions()}</div>
          <p class="panel-note">${icon('info')} 所选只是偏好；其余八张牌由系统洗混后随机入座，每人只知道自己这一张。</p>
        </section>
        <aside class="panel setup-ai" aria-labelledby="ai-title">
          <div class="panel-head"><span class="kicker">02 / AI 入席</span><h2 id="ai-title">让本地 Magpie 落座</h2></div>
          ${aiBlock}
          <div class="ai-roster">
            <span class="field-label">今晚的八位 AI 镇民 <span>每人有独立性格与记忆</span></span>
            <ul>${aiSeats}</ul>
          </div>
          <div class="setup-counts">
            <span class="field-label">本局配置</span>
            <div class="count-chips">
              <span class="count-chip">狼人 ×3</span><span class="count-chip">平民 ×3</span><span class="count-chip">预言家 ×1</span><span class="count-chip">女巫 ×1</span><span class="count-chip">猎人 ×1</span>
            </div>
          </div>
        </aside>
      </div>
      <div class="setup-bottombar">
        <div class="setup-bottombar-copy"><span class="kicker">准备好了吗</span><p>灯一灭，游戏就开始了。全程约 10–15 分钟。</p></div>
        <div class="setup-cta">
          <button type="button" class="btn btn-gold btn-lg" data-action="start-game" ${canStart ? '' : 'disabled'}>落座，入夜 ${icon('arrow-right')}</button>
          <button type="button" class="text-btn" data-action="start-demo">${online ? '用离线演练模式试玩' : '没有 Magpie？先离线演练 →'}</button>
        </div>
      </div>
    </main>
  </div>`;
}

/* ─────────────────────────────  游戏壳  ───────────────────────────── */

function phaseTone(g) {
  return app.prompt?.tone || app.loading?.tone || PHASE_META[g.phase]?.tone || 'night';
}

function renderGame() {
  const g = app.game;
  if (!g) return renderLanding();
  const meta = PHASE_META[g.phase] ?? PHASE_META.night;
  const step = meta.step;
  const steps = STEP_LABELS.map((label, i) => {
    const cls = g.phase === 'over' || i < step ? 'is-done' : i === step ? 'is-current' : '';
    return `<li class="${cls}"><span>${i + 1}</span><b>${label}</b></li>`;
  }).join('');
  return `
  <div class="view game" data-tone="${phaseTone(g)}">
    <header class="game-top">
      ${brandBlock()}
      <div class="game-progress" aria-label="游戏进度">
        <div class="progress-day"><span class="phase-chip">${esc(meta.label)}</span><span>第 <b>${g.round}</b> 天</span></div>
        <ol class="step-track">${steps}</ol>
      </div>
      <div class="game-top-actions">
        <a class="icon-btn" href="/multi.html" title="回到多人桌">${icon('users')}<span>多人桌</span></a>
        <button type="button" class="icon-btn" data-action="open-notebook" title="你的私密手记">${icon('notebook')}<span>手记</span></button>
        <button type="button" class="icon-btn" data-action="open-rules" title="查看镇规">${icon('scroll')}<span>镇规</span></button>
        <button type="button" class="icon-btn" data-action="request-exit" title="离开本局">${icon('close')}<span>离镇</span></button>
      </div>
    </header>
    <main id="main-content" class="game-grid">
      <aside class="roster-col" aria-label="九位镇民">
        <div class="col-head"><span>今夜入席</span><small>${E.aliveIds(g).length} / 9 在席</small></div>
        <div class="roster">${renderRoster(g)}</div>
        ${renderMyCard(g)}
      </aside>
      <section class="stage-col" aria-live="polite" aria-atomic="true">
        <div class="stage tone-${phaseTone(g)}">
          <div class="stage-backdrop" aria-hidden="true"><i></i><i></i><i></i></div>
          ${renderStage(g)}
        </div>
      </section>
      <aside class="chronicle-col" aria-label="公开夜谈记录">
        <div class="col-head"><span>夜谈手记</span><small>所有人可见</small></div>
        <div class="chronicle" id="chronicle">${renderChronicle(g)}</div>
      </aside>
    </main>
    ${app.showRoleReveal ? renderRoleReveal(g) : ''}
    ${renderModal()}
  </div>`;
}

function renderRoster(g) {
  const humanRole = g.players[0].role;
  return g.players
    .map((p) => {
      const isActor = app.loading?.actorId === p.id;
      const speakingNow = E.currentSpeaker(g) === p.id && p.alive;
      const wolfMate = humanRole === 'werewolf' && p.role === 'werewolf' && p.id !== 1 && p.alive;
      let tag = '';
      if (!p.alive) tag = `<span class="seat-tag is-dead">离场</span>`;
      else if (isActor || speakingNow) tag = `<span class="seat-tag is-speaking">${isActor ? '思考中' : '发言中'}</span>`;
      else if (wolfMate) tag = `<span class="seat-tag is-wolf">同伴</span>`;
      else if (p.isHuman) tag = `<span class="seat-tag is-you">你</span>`;
      return `<div class="seat-item ${p.isHuman ? 'is-human' : ''} ${!p.alive ? 'is-dead' : ''} ${isActor || speakingNow ? 'is-speaking' : ''}">
        <span class="seat-id">${p.id}</span>${avatarHtml(p, 'md')}
        <span class="seat-copy"><strong>${esc(p.isHuman ? '你' : p.name)}</strong><small>${esc(p.title)}</small></span>
        ${tag}
      </div>`;
    })
    .join('');
}

function renderMyCard(g) {
  const me = g.players[0];
  const def = E.ROLE_DEFS[me.role];
  return `<div class="my-card role-${me.role}" style="--role-color:${def.color}">
    <div class="my-card-head"><span>你的底牌</span><button type="button" class="mini-link" data-action="open-notebook">打开手记 ${icon('notebook')}</button></div>
    <div class="my-card-main">${roleIcon(me.role)}<div><strong>${def.name}</strong><span>${def.campName} · ${me.alive ? '在席' : '已出局'}</span></div></div>
    <p>${esc(def.short)}</p>
  </div>`;
}

function renderChronicle(g) {
  if (!g.transcript.length) {
    return `<div class="chron-empty"><span class="chron-empty-seal">${icon('message')}</span><p>夜色还未开口。</p><small>天亮之后，每句话都会记在这里。</small></div>`;
  }
  const html = [];
  for (const e of g.transcript) {
    if (e.kind === 'order') {
      html.push(`<div class="chron-order"><span>${icon('message')} 第 ${e.round} 天 · 发言顺序</span><div>${e.order.map((id) => `<b>${id}号 ${esc(playerName(E.getPlayer(g, id)))}</b>`).join('<i>›</i>')}</div></div>`);
    } else if (e.kind === 'dawn') {
      const text = !e.deaths.length ? '平安夜，无人离场。' : `昨夜，${e.deaths.map((id) => `${id}号 ${esc(playerName(E.getPlayer(g, id)))}`).join('、')} 倒牌。`;
      html.push(`<div class="chron-dawn"><span class="chron-dawn-ico">${icon(e.deaths.length ? 'skull' : 'sun')}</span><div><span>第 ${e.round} 天 · 天亮了</span><p>${text}</p></div></div>`);
    } else if (e.kind === 'speech') {
      const p = E.getPlayer(g, e.speakerId);
      html.push(`<article class="chron-speech ${p.isHuman ? 'is-human' : ''}">
        <div class="chron-speech-head">${avatarHtml(p, 'sm')}<div><strong>${esc(p.name)}</strong><span>${p.id}号 · ${esc(p.title)}</span></div></div>
        <p>${esc(e.text)}</p>
      </article>`);
    } else if (e.kind === 'vote') {
      let outcome;
      if (e.exiledId != null) outcome = `<b class="vote-out-exiled">${e.exiledId}号 ${esc(playerName(E.getPlayer(g, e.exiledId)))} 被放逐</b>`;
      else if (e.tie) outcome = '<b class="vote-out-tie">平票，无人被放逐</b>';
      else outcome = '<b>无人被放逐</b>';
      html.push(`<div class="chron-vote"><span>${icon('vote')} 第 ${e.round} 天 · 放逐投票</span><p>${outcome}</p></div>`);
    } else if (e.kind === 'hunter') {
      const h = E.getPlayer(g, e.hunterId);
      html.push(`<div class="chron-hunter"><span>${icon('crosshair')} 猎人技能</span><p>${e.targetId == null ? `${e.hunterId}号 ${esc(h.name)} 放下了猎枪。` : `${e.hunterId}号 ${esc(h.name)} 开枪带走了 ${e.targetId}号 ${esc(playerName(E.getPlayer(g, e.targetId)))}。`}</p></div>`);
    }
  }
  return html.join('');
}

function renderStage(g) {
  if (app.prompt) return renderPrompt(g, app.prompt);
  if (app.loading) return renderLoading(app.loading);
  if (g.phase === 'roleReveal') return '';
  return `<div class="stage-inner"><p class="stage-kicker">第 ${g.round} 天</p><h2 class="stage-title">风穿过空椅。</h2></div>`;
}

function renderLoading(load) {
  return `<div class="stage-inner loading-state">
    <p class="stage-kicker">${load.eyebrow || ''}</p>
    <div class="orbit ${load.tone || ''}"><span></span><span></span><span></span>${icon(load.icon || 'moon')}</div>
    <h2 class="stage-title">${load.title || ''}</h2>
    ${load.detail ? `<p class="stage-sub">${load.detail}</p>` : ''}
    <div class="thinking-row"><span></span><span></span><span></span><em>${esc(load.thinking || 'AI 正在思考')}</em></div>
  </div>`;
}

function targetTile(g, id, selected) {
  const p = E.getPlayer(g, id);
  return `<button type="button" class="target-tile ${selected ? 'is-selected' : ''}" data-action="pick-target" data-id="${id}" aria-pressed="${selected}" aria-label="选择 ${id}号 ${esc(p.name)}">
    ${avatarHtml(p, 'lg')}
    <span class="target-name">${esc(p.name)}</span>
    <span class="target-seat">${id}号 · ${esc(p.title)}</span>
    ${selected ? `<span class="target-check">${icon('check')}</span>` : ''}
  </button>`;
}

function targetGrid(g, ids) {
  return `<div class="target-grid ${ids.length <= 4 ? 'is-small' : ''}">${ids.map((id) => targetTile(g, id, app.selected === id)).join('')}</div>`;
}

function renderPrompt(g, p) {
  if (p.kind === 'target') return renderTargetPrompt(g, p);
  if (p.kind === 'speech') return renderSpeechPrompt(g, p);
  if (p.kind === 'witch') return renderWitchPrompt(g, p);
  if (p.kind === 'inspection') return renderInspection(g, p);
  if (p.kind === 'voteResult') return renderVoteResult(g, p);
  if (p.kind === 'notice') return renderNotice(g, p);
  return '';
}

function renderTargetPrompt(g, p) {
  return `<div class="stage-inner prompt-inner">
    <p class="stage-kicker">${p.eyebrow}</p>
    <h2 class="stage-title">${p.title}</h2>
    <p class="stage-sub">${p.subtitle}</p>
    ${p.footer ? `<div class="prompt-aside">${icon('info')} ${p.footer}</div>` : ''}
    ${targetGrid(g, p.candidates)}
    <div class="prompt-actions">
      ${p.allowSkip ? `<button type="button" class="btn btn-ghost" data-action="prompt-skip">${p.skipLabel || '放弃'}</button>` : ''}
      <button type="button" class="btn btn-gold" data-action="confirm-target" ${app.selected == null ? 'disabled' : ''}>${p.confirmLabel || '确认'} ${icon('arrow-right')}</button>
    </div>
  </div>`;
}

function renderSpeechPrompt(g, p) {
  return `<div class="stage-inner prompt-inner speech-prompt">
    <p class="stage-kicker">${p.eyebrow}</p>
    <h2 class="stage-title">${p.title}</h2>
    <p class="stage-sub">${p.subtitle}</p>
    <div class="speech-compose">
      <textarea id="speech-input" maxlength="${SPEECH_MAX}" placeholder="${esc(p.placeholder || '')}" aria-label="你的发言">${esc(app.speechDraft)}</textarea>
      <div class="speech-compose-foot"><span id="speech-count">${app.speechDraft.length} / ${SPEECH_MAX}</span><span>${icon('message')} 所有镇民都会听到并记住</span></div>
    </div>
    <div class="prompt-actions">
      <button type="button" class="btn btn-ghost" data-action="speech-pass">${p.skipLabel || '这轮先过'}</button>
      <button type="button" class="btn btn-gold" data-action="speech-submit">${p.confirmLabel || '发言完毕'} ${icon('arrow-right')}</button>
    </div>
  </div>`;
}

function renderWitchPrompt(g, p) {
  const victim = E.getPlayer(g, p.victimId);
  const antidote = g.potions.antidote;
  const poison = g.potions.poison;
  return `<div class="stage-inner prompt-inner witch-prompt">
    <p class="stage-kicker">${p.eyebrow}</p>
    <h2 class="stage-title">今晚倒牌的，是 <span class="gold">${p.victimId}号 ${esc(victim.name)}</span></h2>
    <p class="stage-sub">${antidote ? '解药泛着微光，毒药在暗处作响。' : '解药瓶已经空了。'}你只能从药囊里取出一瓶药。</p>
    <div class="potion-row">
      <div class="potion ${antidote ? 'is-ready' : 'is-spent'}"><span class="potion-icon">${icon('flask')}</span><div><small>解药</small><strong>${antidote ? '还在' : '已用尽'}</strong></div></div>
      <div class="potion ${poison ? 'is-ready' : 'is-spent'}"><span class="potion-icon">${icon('flask')}</span><div><small>毒药</small><strong>${poison ? '还在' : '已用尽'}</strong></div></div>
    </div>
    <div class="witch-actions">
      <button type="button" class="btn ${antidote ? 'btn-gold' : 'btn-ghost'}" data-action="witch-save" ${antidote ? '' : 'disabled'}>${icon('flask')} 使用解药 · 救下 ${esc(victim.name)}</button>
      <button type="button" class="btn ${app.witchPoison ? 'btn-gold' : 'btn-ghost'}" data-action="witch-poison-toggle" ${poison ? '' : 'disabled'}>${icon('flask')} ${app.witchPoison ? '收起毒药' : '使用毒药'}</button>
      <button type="button" class="btn btn-ghost" data-action="witch-none">收起药囊 · 按兵不动</button>
    </div>
    ${app.witchPoison ? `<div class="witch-poison-panel">
      <div class="prompt-aside">${icon('info')} 选择要毒杀的存活玩家——不包括你自己。</div>
      ${targetGrid(g, p.candidates)}
      <div class="prompt-actions"><button type="button" class="btn btn-danger" data-action="confirm-poison" ${app.selected == null ? 'disabled' : ''}>毒杀 ${app.selected != null ? `${app.selected}号 ${esc(E.getPlayer(g, app.selected).name)}` : '…'}</button></div>
    </div>` : ''}
  </div>`;
}

function renderInspection(g, p) {
  const target = E.getPlayer(g, p.targetId);
  const wolf = p.result === 'wolf';
  return `<div class="stage-inner prompt-inner inspection ${wolf ? 'is-wolf' : 'is-good'}">
    <p class="stage-kicker">${p.eyebrow}</p>
    <div class="eye-orb">${icon('eye')}</div>
    <p class="inspection-lead">你凝视着 <span class="gold">${p.targetId}号 ${esc(target.name)}</span> 的眼睛……</p>
    <h2 class="inspection-word">${wolf ? '狼人' : '好人'}</h2>
    <div class="inspection-stamp">${wolf ? '查杀' : '金水'}</div>
    <p class="inspection-note">${wolf ? '你看见一双在月下泛着幽绿光的眼睛。' : '你没有看见獠牙。至少今夜，这个人站在好人这边。'}</p>
    <button type="button" class="btn btn-gold" data-action="prompt-continue">${p.buttonLabel || '记入手记'} ${icon('arrow-right')}</button>
  </div>`;
}

function renderNotice(g, p) {
  const bullets = p.bullets?.length ? `<ul class="notice-bullets">${p.bullets.map((b) => `<li>${b}</li>`).join('')}</ul>` : '';
  return `<div class="stage-inner notice-inner">
    <p class="stage-kicker">${p.eyebrow || ''}</p>
    <div class="notice-emblem">${icon(p.icon || 'sun')}</div>
    <h2 class="stage-title">${p.title}</h2>
    ${p.subtitle ? `<p class="stage-sub">${p.subtitle}</p>` : ''}
    ${bullets}
    <button type="button" class="btn btn-gold" data-action="prompt-continue">${p.buttonLabel || '继续'} ${icon('arrow-right')}</button>
  </div>`;
}

function renderVoteResult(g, p) {
  const v = g.vote;
  if (!v) return '';
  const max = Math.max(0, ...Object.values(v.tally));
  const rows = Object.entries(v.tally)
    .map(([id, count]) => ({ id: Number(id), count }))
    .sort((a, b) => b.count - a.count || a.id - b.id)
    .map(({ id, count }) => {
      const p = E.getPlayer(g, id);
      const voters = v.ballots.filter((b) => b.targetId === id).map((b) => `${b.voterId}号`);
      return `<div class="vote-row ${v.exiledId === id ? 'is-exiled' : ''}">
        <div class="vote-row-top"><span class="vote-who"><b>${id}号</b> ${esc(playerName(p))}</span><span class="vote-count">${count} 票</span></div>
        <div class="vote-bar"><i style="width:${max ? (count / max) * 100 : 0}%"></i></div>
        <div class="vote-voters">${voters.map((x) => `<span class="vote-chip">${esc(x)}</span>`).join('')}</div>
      </div>`;
    })
    .join('');
  const abstainers = v.ballots.filter((b) => b.targetId == null).map((b) => `${b.voterId}号`);
  let verdict;
  if (v.exiledId != null) verdict = `<span class="gold">${v.exiledId}号 ${esc(playerName(E.getPlayer(g, v.exiledId)))}</span> 被放逐。`;
  else if (v.tie) verdict = `平票。最高票的 ${v.leaders.map((id) => `${id}号`).join('、')} 都没有被放逐。`;
  else verdict = '无人投票，这一轮没有人被放逐。';
  return `<div class="stage-inner prompt-inner vote-result">
    <p class="stage-kicker">${p.eyebrow}</p>
    <h2 class="stage-title">木牌落定。</h2>
    <div class="vote-board">${rows || '<p class="vote-empty">无人得票。</p>'}</div>
    ${abstainers.length ? `<p class="vote-abstain">弃票：${abstainers.join('、')}</p>` : ''}
    <p class="vote-verdict">${verdict}</p>
    <button type="button" class="btn btn-gold" data-action="prompt-continue">${v.exiledId != null ? '送他离开圆桌' : '继续'} ${icon('arrow-right')}</button>
  </div>`;
}

function renderRoleReveal(g) {
  const me = g.players[0];
  const def = E.ROLE_DEFS[me.role];
  const tips = def.tips.map((t) => `<li>${icon('check')}<span>${esc(t)}</span></li>`).join('');
  return `<div class="role-reveal" role="dialog" aria-modal="true" aria-labelledby="reveal-title">
    <div class="role-reveal-back" aria-hidden="true"></div>
    <div class="role-card role-${me.role}" style="--role-color:${def.color}">
      <div class="role-card-top"><span>雾隐镇 · 密函</span><span>NO. ${String(g.seed % 10000).padStart(4, '0')}</span></div>
      <div class="role-sigil">${roleIcon(me.role)}</div>
      <p class="role-card-kicker">你的底牌是</p>
      <h1 id="reveal-title">${def.name}</h1>
      <p class="role-card-title">${def.title} · ${def.campName}</p>
      <p class="role-card-desc">${esc(def.description)}</p>
      <ul class="role-tips">${tips}</ul>
      <p class="role-card-warn">${icon('eye')} 别让任何人看见这张牌。</p>
      <button type="button" class="btn btn-gold btn-lg" data-action="confirm-role">收好身份，入夜 ${icon('arrow-right')}</button>
    </div>
  </div>`;
}

/* ─────────────────────────────  弹窗  ───────────────────────────── */

function renderModal() {
  if (!app.modal) return '';
  let body = '';
  if (app.modal === 'rules') body = renderRulesModal();
  else if (app.modal === 'notebook') body = renderNotebookModal();
  else if (app.modal === 'exit') body = renderExitModal();
  if (!body) return '';
  return `<div class="modal-backdrop" data-action="modal-backdrop">${body}</div>`;
}

function renderRulesModal() {
  const roles = E.ROLE_ORDER.map((r) => {
    const d = E.ROLE_DEFS[r];
    return `<li class="rule-role role-${r}" style="--role-color:${d.color}"><span class="rule-role-ico">${roleIcon(r)}</span><div><strong>${d.name} <em>×${E.ROLE_COUNTS[r]}</em></strong><p>${esc(d.short)}</p></div></li>`;
  }).join('');
  return `<section class="modal modal-rules" role="dialog" aria-modal="true" aria-labelledby="rules-title">
    <button type="button" class="modal-x" data-action="close-modal" aria-label="关闭镇规" data-autofocus>${icon('close')}</button>
    <div class="modal-head"><span class="kicker">镇规 · 九人局</span><h2 id="rules-title">月蚀之夜的规则</h2></div>
    <div class="rules-top">
      <section><h3>九张底牌</h3><ul class="rule-roles">${roles}</ul></section>
      <section><h3>一夜一天</h3><ol class="rule-flow">
        <li><b>入夜</b><span>狼人共同选择一人袭击 → 预言家查验一人 → 女巫决定用药。</span></li>
        <li><b>天亮</b><span>公布昨夜倒牌的人（不公布身份与死因）。</span></li>
        <li><b>圆桌发言</b><span>存活者按顺序发言，可以陈述、质疑、撒谎或沉默。</span></li>
        <li><b>放逐投票</b><span>每人一票，可投他人或弃票，不能投自己。得票最高且唯一者出局。</span></li>
      </ol></section>
    </div>
    <section class="rule-fineprint"><h3>胜负与细节</h3><ul>
      <li><b>好人胜：</b>所有狼人出局。</li>
      <li><b>狼人胜：</b>所有平民出局，或所有神职（预言家 / 女巫 / 猎人）出局，或狼人存活数不少于好人存活数（绑票）。</li>
      <li><b>女巫：</b>解药、毒药各一瓶，每晚至多使用一瓶；解药可以救自己。被毒死的猎人不能开枪。</li>
      <li><b>猎人：</b>被狼人杀害或被放逐时，可开枪带走一名存活玩家，也可放弃。被猎人带走的玩家不能发动技能。</li>
      <li><b>平票：</b>无人出局。死亡玩家的身份在终局前不公开。</li>
    </ul></section>
    <p class="modal-note">${icon('info')} 八位 AI 镇民由本地 Magpie 网关驱动。每位 AI 只看到公开记录和自己的底牌——他们不知道你的身份，除非你的发言露出了破绽。</p>
    <div class="modal-actions"><button type="button" class="btn btn-gold" data-action="close-modal">读完了</button></div>
  </section>`;
}

function renderNotebookModal() {
  const g = app.game;
  if (!g) return '';
  const me = g.players[0];
  const def = E.ROLE_DEFS[me.role];
  let secret = '';
  if (me.role === 'werewolf') {
    const mates = g.players.filter((p) => p.role === 'werewolf' && p.id !== 1);
    secret = `<div class="note-block"><h3>狼群</h3><p>${mates.map((p) => `${p.id}号 ${esc(p.name)}（${p.alive ? '存活' : '已出局'}）`).join('、') || '你是最后一只狼。'}</p></div>`;
  } else if (me.role === 'seer') {
    const checks = g.seerChecks.filter((c) => c.seerId === 1);
    secret = `<div class="note-block"><h3>查验记录</h3>${checks.length ? `<ul class="check-list">${checks.map((c) => `<li><span>第 ${c.round} 夜 · ${c.targetId}号 ${esc(E.getPlayer(g, c.targetId).name)}</span><b class="${c.result === 'wolf' ? 'is-wolf' : 'is-good'}">${c.result === 'wolf' ? '狼人 · 查杀' : '好人 · 金水'}</b></li>`).join('')}</ul>` : '<p>还没有查验过谁。</p>'}</div>`;
  } else if (me.role === 'witch') {
    secret = `<div class="note-block"><h3>药囊</h3><p>解药：${g.potions.antidote ? '还在' : '已用尽'}　·　毒药：${g.potions.poison ? '还在' : '已用尽'}</p><p class="note-small">每晚至多使用一瓶。</p></div>`;
  } else if (me.role === 'hunter') {
    secret = `<div class="note-block"><h3>猎枪</h3><p>被狼人杀害或被放逐时可开枪；被毒杀则不能开枪。</p></div>`;
  }
  const logs = g.privateLog.length
    ? [...g.privateLog].reverse().map((l) => `<li><span>第 ${l.round} 天</span><p>${esc(l.text)}</p></li>`).join('')
    : '<li class="note-empty">你的夜晚还很安静。</li>';
  return `<section class="modal modal-notebook" role="dialog" aria-modal="true" aria-labelledby="notebook-title">
    <button type="button" class="modal-x" data-action="close-modal" aria-label="关闭手记" data-autofocus>${icon('close')}</button>
    <div class="modal-head"><span class="kicker">仅你可见</span><h2 id="notebook-title">你的手记</h2></div>
    <div class="notebook-id role-${me.role}" style="--role-color:${def.color}"><span class="notebook-id-ico">${roleIcon(me.role)}</span><div><strong>${def.name}</strong><span>${def.campName} · ${def.title}</span></div></div>
    <p class="notebook-desc">${esc(def.description)}</p>
    ${secret}
    <div class="notebook-log"><h3>夜行记录</h3><ul>${logs}</ul></div>
    <p class="modal-note">${icon('eye')} 把这张手记藏好。AI 镇民看不到它。</p>
  </section>`;
}

function renderExitModal() {
  return `<section class="modal modal-exit" role="dialog" aria-modal="true" aria-labelledby="exit-title">
    <button type="button" class="modal-x" data-action="close-modal" aria-label="关闭" data-autofocus>${icon('close')}</button>
    <div class="modal-head"><span class="kicker">离镇</span><h2 id="exit-title">要放下这局吗？</h2></div>
    <p class="modal-copy">未结束的这一局不会保留。雾里的位置，会留给下一位旅人。</p>
    <div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">继续这局</button><button type="button" class="btn btn-danger" data-action="confirm-exit">离开本局</button></div>
  </section>`;
}

/* ─────────────────────────────  终局  ───────────────────────────── */

function renderResult() {
  const g = app.game;
  if (!g?.winner) return renderLanding();
  const w = g.winner;
  const me = g.players[0];
  const def = E.ROLE_DEFS[me.role];
  const humanWon = (me.camp === 'wolf' ? 'wolves' : 'good') === w.side;
  const revealCards = g.players
    .map((p) => {
      const d = E.ROLE_DEFS[p.role];
      return `<article class="reveal-card role-${p.role} ${p.isHuman ? 'is-you' : ''} ${p.alive ? '' : 'is-dead'}" style="--role-color:${d.color}">
        <div class="reveal-card-head">${avatarHtml(p, 'md')}<div><strong>${esc(p.name)}</strong><span>${p.id}号 · ${esc(p.title)}</span></div>${p.isHuman ? '<em>你的底牌</em>' : ''}</div>
        <div class="reveal-role">${roleIcon(p.role)}<span>${d.name}</span><small>${d.campName}</small></div>
        <p>${p.alive ? '活到了最后' : `第 ${p.death?.round ?? '?'} 天离场`}</p>
      </article>`;
    })
    .join('');
  const memories = Object.entries(g.aiMemory || {})
    .map(([id, m]) => ({ id: Number(id), p: E.getPlayer(g, Number(id)), text: typeof m === 'string' ? m : m.text }))
    .filter((x) => x.text);
  const memoryCards = memories.length
    ? memories.map((x) => `<blockquote class="memory-card"><p>“${esc(x.text)}”</p><footer><strong>${esc(x.p.name)}</strong><span>${x.id}号 · ${E.ROLE_DEFS[x.p.role].name}</span></footer></blockquote>`).join('')
    : '<p class="reveal-empty">这一局的 AI 镇民把秘密带进了雾里。</p>';
  return `<div class="view result result-${w.side}">
    <div class="result-atmosphere" aria-hidden="true"></div>
    <header class="shell-nav">${brandBlock('go-landing')}<a class="nav-link" href="/multi.html">${icon('users')} 回到多人桌</a><button type="button" class="nav-link" data-action="go-landing">${icon('arrow-left')} 回到封面</button></header>
    <main id="main-content" class="result-main">
      <section class="result-hero">
        <p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>${icon('crown')} 第 ${g.round} 天 · 终局</p>
        <h1 class="result-verdict"><span>${w.side === 'good' ? '好人阵营' : '狼人阵营'}</span>胜利</h1>
        <p class="result-reason">${esc(w.reason)}</p>
        <div class="result-you ${humanWon ? 'is-win' : 'is-lose'}"><span>你的底牌 · ${def.name}</span><strong>${humanWon ? '你赢了这一夜。' : '这一夜，你输了。'}</strong></div>
      </section>
      <section class="result-section"><div class="section-title"><span class="kicker">THE REVEAL</span><h2>底牌揭晓</h2></div><div class="reveal-grid">${revealCards}</div></section>
      <section class="result-section result-split">
        <div class="result-recap"><div class="section-title"><span class="kicker">THE NIGHT LOG</span><h2>这一夜发生了什么</h2></div><div class="result-chronicle">${renderChronicle(g)}</div></div>
        <div class="result-memories"><div class="section-title"><span class="kicker">AFTER DARK</span><h2>AI 镇民的私语</h2></div><div class="memory-grid">${memoryCards}</div></div>
      </section>
      <div class="result-actions">
        <button type="button" class="btn btn-gold btn-lg" data-action="rematch">${icon('refresh')} 再开一局</button>
        <button type="button" class="btn btn-ghost btn-lg" data-action="go-setup">${icon('dice')} 换一种身份</button>
        <button type="button" class="text-btn" data-action="go-landing">回到封面</button>
      </div>
    </main>
  </div>`;
}

function renderFatal() {
  return `<div class="view fatal">
    <div class="setup-glow" aria-hidden="true"></div>
    <main class="fatal-main"><p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>雾里出了岔子</p><h1>这一页，没能翻过去。</h1><p class="fatal-msg">${esc(app.fatal?.message || '未知错误')}</p><div class="hero-actions"><button type="button" class="btn btn-gold btn-lg" data-action="go-landing">回到封面</button></div></main>
  </div>`;
}

/* ─────────────────────────────  控制器  ───────────────────────────── */

function showToast(message, tone = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  el.innerHTML = `<span class="toast-ico">${icon(tone === 'error' ? 'info' : 'check')}</span><span>${esc(message)}</span>`;
  toastRoot.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-show'));
  window.setTimeout(() => {
    el.classList.remove('is-show');
    window.setTimeout(() => el.remove(), 260);
  }, 3200);
}

function syncSetupModel() {
  const models = app.status?.models || [];
  if (!models.length) return;
  if (app.setup.model && models.some((m) => m.id === app.setup.model)) return;
  if (app.settings.model && models.some((m) => m.id === app.settings.model)) {
    app.setup.model = app.settings.model;
  } else {
    app.setup.model = app.status.recommended || models[0].id;
  }
}

async function refreshStatus(showFeedback = false) {
  app.statusLoading = true;
  if (app.view === 'landing' || app.view === 'setup') render();
  try {
    const res = await fetch('/api/magpie/status', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    app.status = await res.json();
  } catch (error) {
    app.status = {
      online: false,
      error: '本地游戏服务没有回应，请确认 npm start 仍在运行。',
      models: [],
      modelCount: 0,
      recommended: null,
      latencyMs: 0,
    };
  }
  app.statusLoading = false;
  syncSetupModel();
  if (app.view === 'landing' || app.view === 'setup') render();
  if (showFeedback) {
    if (app.status.online) showToast(`已连接本地 Magpie · ${app.status.modelCount} 个模型在线`, 'success');
    else showToast('未检测到本地 Magpie。请先打开 Magpie 桌面端，再点击重试。', 'error');
  }
  return app.status;
}

function startNewGame({ mode = 'magpie' } = {}) {
  if (mode === 'magpie' && !app.status?.online) {
    showToast('本地 Magpie 还没有连接。可以先点“离线演练”试玩，或启动 Magpie 后重试。', 'error');
    return;
  }
  if (mode === 'magpie' && !app.setup.model) {
    showToast('还没有选择主脑模型。请回到设置页重新检测 Magpie。', 'error');
    return;
  }
  const modelObj = (app.status?.models || []).find((m) => m.id === app.setup.model);
  const seed = Math.floor(Math.random() * 0xFFFFFFFF) >>> 0;
  app.runId += 1;
  app.game = E.createGame({
    userRole: app.setup.rolePref,
    seed,
    model: mode === 'magpie' ? app.setup.model : '',
    modelName: mode === 'magpie' ? modelObj?.display_name || app.setup.model : '离线演练',
    mode,
    now: Date.now(),
  });
  app.view = 'game';
  app.showRoleReveal = true;
  app.prompt = null;
  app.loading = null;
  app.modal = null;
  app.fatal = null;
  app.selected = null;
  app.witchPoison = false;
  app.speechDraft = '';
  if (mode === 'magpie') {
    app.settings.model = app.setup.model;
    saveSettings();
  }
  render();
}

function setLoading(load) {
  app.loading = load;
  app.prompt = null;
  app.selected = null;
  app.witchPoison = false;
  render();
}

function askUser(prompt) {
  return new Promise((resolve) => {
    app.loading = null;
    app.prompt = { ...prompt, tone: prompt.tone || PHASE_META[app.game.phase]?.tone || 'night' };
    app.promptResolve = resolve;
    app.selected = null;
    app.witchPoison = false;
    app.speechDraft = '';
    render();
  });
}

function respondPrompt(value) {
  const resolve = app.promptResolve;
  app.prompt = null;
  app.promptResolve = null;
  app.selected = null;
  app.witchPoison = false;
  app.speechDraft = '';
  if (resolve) resolve(value);
}

async function callModel(messages, sampling) {
  const res = await fetch('/api/magpie/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: app.game.config.model,
      messages,
      temperature: sampling.temperature,
      max_tokens: sampling.max_tokens,
      response_format: { type: 'json_object' },
    }),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* 交由下面统一报错 */
  }
  if (!res.ok || !data?.ok) throw new Error(data?.error?.message || `Magpie 请求失败（${res.status}）`);
  return data.content || '';
}

/**
 * 调用一次 AI 任务；解析或校验失败时自动带纠错提示重试一次。
 * 仍失败返回 null，由调用方采用兜底策略，保证游戏不卡死。
 */
async function askAI(task, g, playerId, extra = {}) {
  if (g.config.mode === 'demo') {
    await sleep(160);
    const raw = demoAIResponse(task, g, playerId, extra);
    const norm = normalizeAIResponse(task, g, playerId, raw);
    if (norm?.memory) setAIMemory(g, playerId, norm.memory);
    return norm;
  }
  const prompt = buildPrompt(task, g, playerId, extra);
  let lastText = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      let messages = prompt.messages;
      if (attempt > 0) {
        messages = [
          ...prompt.messages,
          { role: 'assistant', content: lastText.slice(0, 2000) || '（空）' },
          { role: 'user', content: '上一次回复无法解析为要求的 JSON。请只按原要求重新输出一个 JSON 对象，不要任何额外文字或代码围栏。' },
        ];
      }
      const content = await callModel(messages, prompt);
      lastText = content || '';
      const raw = parseAIJson(content);
      const norm = normalizeAIResponse(task, g, playerId, raw);
      if (norm) {
        if (norm.memory) setAIMemory(g, playerId, norm.memory);
        return norm;
      }
    } catch (error) {
      app.lastAIError = String(error?.message || error);
    }
    await sleep(250);
  }
  return null;
}

function fallbackSpeech(g, playerId) {
  const me = E.getPlayer(g, playerId);
  const others = E.alivePlayers(g).filter((p) => p.id !== playerId);
  const suspect = randomOf(others) ?? me;
  if (me.role === 'seer') {
    const check = [...g.seerChecks].reverse().find((c) => c.seerId === playerId);
    if (check) return `我是预言家，我查验过${check.targetId}号——${check.result === 'wolf' ? '查杀' : '金水'}。今天请好人认真考虑我的信息，重点看${suspect.id}号。`;
    return '我是预言家。我的查验信息会在合适的时候公布，先听大家发言。';
  }
  if (me.role === 'werewolf') return `我觉得${suspect.id}号刚才的发言有点太稳了，像是在等别人先表态。我先把怀疑放在${suspect.id}号。`;
  if (me.role === 'witch') return `我暂时没有更多信息。${suspect.id}号的态度值得留意，我会再听一轮。`;
  if (me.role === 'hunter') return `我是好人，没有夜间信息。${suspect.id}号的话让我有些在意。`;
  return `我听下来对${suspect.id}号有些怀疑。${suspect.id}号说得有些含糊，这一票我先记在心里。`;
}

function fallbackVoteTarget(g, playerId) {
  const me = E.getPlayer(g, playerId);
  const all = E.alivePlayers(g).filter((p) => p.id !== playerId);
  if (me.role === 'seer') {
    const check = [...g.seerChecks].reverse().find((c) => c.seerId === playerId && c.result === 'wolf' && E.getPlayer(g, c.targetId).alive);
    if (check) return check.targetId;
  }
  const pool = me.role === 'werewolf' ? all.filter((p) => p.role !== 'werewolf') : all;
  return randomOf(pool.length ? pool : all)?.id ?? null;
}

function fallbackSeerTarget(g, seerId) {
  const aliveOthers = E.alivePlayers(g).filter((p) => p.id !== seerId);
  const checked = new Set(g.seerChecks.filter((c) => c.seerId === seerId).map((c) => c.targetId));
  return (randomOf(aliveOthers.filter((p) => !checked.has(p.id))) ?? randomOf(aliveOthers))?.id ?? null;
}

async function wolfStep(g) {
  const wolves = E.alivePlayers(g).filter((p) => p.role === 'werewolf');
  if (!wolves.length) return;
  const humanWolf = wolves.find((p) => p.isHuman);
  if (humanWolf) {
    const mateNames = wolves.filter((p) => p.id !== 1).map((p) => `${p.id}号 ${p.name}（存活）`).join('、') || '你是最后一匹狼。';
    setLoading({ eyebrow: `第 ${g.round} 夜 · 狼群聚首`, title: '月光把影子拉得很长。', detail: '狼队友在暗处望着你，把今晚的刀交到你手里。', tone: 'night', icon: 'wolf' });
    await pause(550);
    const candidates = E.alivePlayers(g).filter((p) => p.role !== 'werewolf').map((p) => p.id);
    await askUser({
      kind: 'target',
      purpose: 'wolf',
      eyebrow: `第 ${g.round} 夜 · 狼人行动`,
      title: '狼群今夜要袭击谁？',
      subtitle: '选中一名非狼人玩家。等天亮，镇上的灯就会少一盏。',
      candidates,
      confirmLabel: '锁定猎物',
      allowSkip: false,
      footer: `你的狼队友：${mateNames}`,
      tone: 'night',
    }).then((res) => {
      if (res?.targetId == null) throw new Error('没有选择狼人袭击目标');
      E.setWolfTarget(g, res.targetId);
    });
    setLoading({ eyebrow: `第 ${g.round} 夜 · 狼人行动`, title: '狼影消失在雾里', detail: '它们已经选好了今夜的猎物。', tone: 'night', icon: 'wolf' });
    await pause(450);
    return;
  }

  setLoading({ eyebrow: `第 ${g.round} 夜 · 狼人行动`, title: '狼影在雾中低语', detail: '它们正在挑选今夜的猎物…', tone: 'night', icon: 'wolf' });
  const results = await Promise.all(wolves.map(async (p) => ({ playerId: p.id, out: await askAI('wolf', g, p.id) })));
  const proposals = results
    .filter((r) => r.out?.target != null)
    .map((r) => ({ playerId: r.playerId, targetId: r.out.target, reason: r.out.reason || '' }));
  if (proposals.length) E.recordWolfProposals(g, proposals);
  if (g.night.wolfTarget == null) {
    const candidates = E.alivePlayers(g).filter((p) => p.role !== 'werewolf').map((p) => p.id);
    if (!candidates.length) throw new Error('没有可供狼人袭击的目标');
    E.setWolfTarget(g, randomOf(candidates));
  }
  await pause(220);
}

async function seerStep(g) {
  const seer = E.findRole(g, 'seer');
  if (!seer?.alive) return;
  if (seer.isHuman) {
    setLoading({ eyebrow: `第 ${g.round} 夜 · 预言家`, title: '月光落在你的手背上。', detail: '今晚，你想看穿谁的眼睛？', tone: 'night', icon: 'eye' });
    await pause(450);
    const candidates = E.alivePlayers(g).filter((p) => p.id !== 1).map((p) => p.id);
    const res = await askUser({
      kind: 'target',
      purpose: 'seer',
      eyebrow: `第 ${g.round} 夜 · 预言家查验`,
      title: '今晚，你想看穿谁？',
      subtitle: '选择一名存活玩家。你会得知他属于狼人，还是好人。',
      candidates,
      confirmLabel: '凝望他的眼睛',
      allowSkip: false,
      footer: `已查验：${g.seerChecks.filter((c) => c.seerId === 1).map((c) => `${c.targetId}号`).join('、') || '无'}`,
      tone: 'night',
    });
    const result = E.setSeerCheck(g, res.targetId);
    await askUser({ kind: 'inspection', eyebrow: `第 ${g.round} 夜 · 预言家查验`, tone: 'night', targetId: res.targetId, result, buttonLabel: '记入手记' });
  } else {
    setLoading({ eyebrow: `第 ${g.round} 夜 · 预言家行动`, title: '有人正借着月光辨认面孔', detail: '预言家正在查验一位镇民的底牌…', tone: 'night', icon: 'eye' });
    const out = await askAI('seer', g, seer.id);
    const target = out?.target ?? fallbackSeerTarget(g, seer.id);
    if (target == null) return;
    E.setSeerCheck(g, target);
  }
  await pause(160);
}

async function witchStep(g) {
  const witch = E.findRole(g, 'witch');
  if (!witch?.alive) return;
  const victimId = g.night.wolfTarget;
  if (witch.isHuman) {
    const candidates = E.alivePlayers(g).filter((p) => p.id !== 1).map((p) => p.id);
    const res = await askUser({ kind: 'witch', eyebrow: `第 ${g.round} 夜 · 女巫行动`, tone: 'night', victimId, candidates });
    const action = res?.action ?? 'none';
    if (action === 'save') E.setWitchAction(g, 'save');
    else if (action === 'poison') E.setWitchAction(g, 'poison', res.targetId);
    else E.setWitchAction(g, 'none');
    if (action !== 'none') {
      setLoading({
        eyebrow: `第 ${g.round} 夜 · 女巫行动`,
        title: action === 'save' ? '药香驱散了寒意' : '一滴毒药，落入杯中',
        detail: action === 'save' ? '你悄悄拨亮了今晚的一盏灯。' : '你收起了药瓶，听着夜色重新安静下来。',
        tone: 'night',
        icon: 'flask',
      });
      await pause(600);
    }
  } else {
    setLoading({ eyebrow: `第 ${g.round} 夜 · 女巫行动`, title: '药香在夜色里散开', detail: '女巫正在决定，今晚的药该落在谁身上…', tone: 'night', icon: 'flask' });
    const out = await askAI('witch', g, witch.id, { victimId });
    if (out) E.setWitchAction(g, out.action, out.target ?? null);
    else E.setWitchAction(g, 'none');
    await pause(180);
  }
}

async function nightPhase(g) {
  setLoading({ eyebrow: `第 ${g.round} 夜 · 入夜`, title: '雾锁孤镇，万籁俱寂', detail: '九盏灯次第熄灭，只有月亮还醒着。', tone: 'night', icon: 'moon' });
  await pause(800);
  await wolfStep(g);
  await seerStep(g);
  await witchStep(g);
  E.resolveNight(g);
  await pause(260);
}

async function resolveHunter(g) {
  const ph = g.pendingHunter;
  if (!ph) return;
  const hunter = E.getPlayer(g, ph.hunterId);
  if (hunter.isHuman) {
    const candidates = E.aliveIds(g).filter((id) => id !== hunter.id);
    const res = await askUser({
      kind: 'target',
      purpose: 'hunter',
      eyebrow: `第 ${g.round} 天 · 猎人技能`,
      tone: ph.trigger === 'night' ? 'dawn' : 'day',
      title: '你倒下了，但枪还在手里。',
      subtitle: '你可以开枪带走一名存活玩家，也可以放下猎枪，让他们继续。',
      candidates,
      confirmLabel: '扣下扳机',
      allowSkip: true,
      skipLabel: '放下猎枪',
    });
    E.shootHunter(g, res?.targetId ?? null);
  } else {
    setLoading({ eyebrow: `第 ${g.round} 天 · 猎人技能`, title: '有人缓缓举起了猎枪', detail: '猎人倒下前，枪口指向了雾里的某个人…', tone: 'dawn', icon: 'crosshair' });
    await pause(450);
    const out = await askAI('hunter', g, hunter.id, { trigger: ph.trigger });
    let target = out?.target ?? null;
    if (!out) target = randomOf(E.aliveIds(g).filter((id) => id !== hunter.id)) ?? null;
    E.shootHunter(g, target);
    await pause(180);
  }
  const event = g.transcript[g.transcript.length - 1];
  if (event?.kind === 'hunter') {
    const target = event.targetId != null ? E.getPlayer(g, event.targetId) : null;
    await askUser({
      kind: 'notice',
      eyebrow: `第 ${g.round} 天 · 猎人的最后一枪`,
      tone: 'dawn',
      icon: 'crosshair',
      title: target ? `${hunter.id}号 ${esc(hunter.name)} 带走了 ${event.targetId}号 ${esc(target.name)}。` : `${hunter.id}号 ${esc(hunter.name)} 放下了猎枪。`,
      subtitle: target ? '枪声在雾里滚了一圈，又归于安静。' : '没有枪声。只有雾，慢慢合上了。',
      buttonLabel: '继续',
    });
  }
}

async function dawnPhase(g) {
  const event = [...g.transcript].reverse().find((e) => e.kind === 'dawn' && e.round === g.round);
  const deaths = event?.deaths || [];
  const deadNames = deaths.map((id) => `${id}号 ${E.getPlayer(g, id).isHuman ? '你' : E.getPlayer(g, id).name}`).join('、');
  await askUser({
    kind: 'notice',
    eyebrow: `第 ${g.round} 天 · 天亮了`,
    tone: 'dawn',
    icon: deaths.length ? 'skull' : 'sun',
    title: deaths.length ? `${deadNames} 倒牌` : '昨夜，是平安夜',
    subtitle: deaths.length ? '晨雾漫过门槛。昨夜，有人没能醒来。' : '晨雾漫过门槛。昨夜，无人离场。',
    buttonLabel: deaths.length ? '直面今日的圆桌' : '开始今日发言',
  });
  if (g.pendingHunter) await resolveHunter(g);
  if (g.winner) return;
  E.startSpeeches(g);
  await pause(250);
}

async function speechPhase(g) {
  while (g.phase === 'speeches') {
    const sid = E.currentSpeaker(g);
    const p = E.getPlayer(g, sid);
    if (p.isHuman) {
      setLoading({ eyebrow: `第 ${g.round} 天 · 圆桌发言`, title: '轮到你发言了', detail: '所有镇民的目光都落在你身上。', tone: 'day', icon: 'message' });
      await pause(350);
      const res = await askUser({
        kind: 'speech',
        eyebrow: `第 ${g.round} 天 · 圆桌发言`,
        tone: 'day',
        title: '轮到你发言了。',
        subtitle: '所有镇民都听着。你可以分析局势、表达怀疑——或者，讲一个无懈可击的故事。',
        placeholder: '例：我是好人。昨晚的信息还不够，我先说说对…的看法…',
        confirmLabel: '发言完毕',
        skipLabel: '这轮先过',
      });
      const text = String(res?.text ?? '').trim() || '这一轮我先过，听听大家怎么说。';
      E.addSpeech(g, sid, text);
      app.loading = null;
      render();
      await pause(260);
    } else {
      setLoading({
        eyebrow: `第 ${g.round} 天 · 圆桌发言`,
        title: `${p.name} 正在发言`,
        detail: p.persona,
        tone: 'day',
        icon: 'message',
        actorId: p.id,
      });
      const out = await askAI('speech', g, sid);
      const text = out?.speech || fallbackSpeech(g, sid);
      E.addSpeech(g, sid, text);
      app.loading = null;
      render();
      await pause(420);
    }
  }
  app.loading = null;
}

async function votePhase(g) {
  const ballots = [];
  const human = E.getPlayer(g, 1);
  if (human.alive) {
    setLoading({ eyebrow: `第 ${g.round} 天 · 放逐投票`, title: '木牌已经发到你手里', detail: '每个人都在低头看自己的那一票。', tone: 'day', icon: 'vote' });
    await pause(400);
    const candidates = E.alivePlayers(g).filter((p) => p.id !== 1).map((p) => p.id);
    const res = await askUser({
      kind: 'target',
      purpose: 'vote',
      eyebrow: `第 ${g.round} 天 · 放逐投票`,
      tone: 'day',
      title: '这一票，你投向谁？',
      subtitle: '被放逐者将离开圆桌。你相信谁的话，又愿意为哪句话负责？',
      candidates,
      confirmLabel: '投出这一票',
      allowSkip: true,
      skipLabel: '弃票',
    });
    ballots.push({ voterId: 1, targetId: res?.targetId ?? null });
  }
  setLoading({ eyebrow: `第 ${g.round} 天 · 放逐投票`, title: '所有人同时落笔', detail: '木牌被一张张扣进票匣，钟声敲了三下…', tone: 'day', icon: 'vote' });
  const voters = E.alivePlayers(g).filter((p) => p.id !== 1);
  const aiBallots = await Promise.all(
    voters.map(async (p) => {
      const out = await askAI('vote', g, p.id);
      const targetId = out ? (out.target ?? null) : fallbackVoteTarget(g, p.id);
      return { voterId: p.id, targetId };
    }),
  );
  ballots.push(...aiBallots);
  E.castVotes(g, ballots);
  await pause(200);
  await askUser({ kind: 'voteResult', eyebrow: `第 ${g.round} 天 · 票型揭晓`, tone: 'day' });
  if (g.pendingHunter) await resolveHunter(g);
  if (g.winner) return;
  E.beginNight(g);
  await pause(300);
}

function finishGame(g) {
  app.view = 'result';
  app.prompt = null;
  app.loading = null;
  app.modal = null;
  app.showRoleReveal = false;
  app.selected = null;
  saveLastGame(g);
  render();
  window.scrollTo(0, 0);
}

async function runGameLoop() {
  const g = app.game;
  if (!g) return;
  try {
    while (!g.winner) {
      await nightPhase(g);
      if (app.game !== g) return;
      await dawnPhase(g);
      if (app.game !== g) return;
      if (g.winner) break;
      await speechPhase(g);
      if (app.game !== g) return;
      await votePhase(g);
      if (app.game !== g) return;
    }
    if (app.game === g) finishGame(g);
  } catch (error) {
    console.error('[mistveil] 游戏流程异常', error);
    if (app.game === g) {
      app.fatal = { message: `这局游戏在“${PHASE_META[g.phase]?.label || g.phase}”阶段出了点意外：${String(error?.message || error)}` };
      app.prompt = null;
      app.loading = null;
      render();
    }
  }
}

async function handleAction(action, el, event) {
  switch (action) {
    case 'go-landing':
      app.view = 'landing';
      app.game = null;
      app.fatal = null;
      app.modal = null;
      app.prompt = null;
      app.loading = null;
      app.showRoleReveal = false;
      render();
      break;
    case 'go-setup':
      app.view = 'setup';
      app.modal = null;
      app.fatal = null;
      syncSetupModel();
      render();
      break;
    case 'refresh-status':
      await refreshStatus(true);
      break;
    case 'open-rules':
      app.modal = 'rules';
      render();
      break;
    case 'close-modal':
      app.modal = null;
      render();
      break;
    case 'modal-backdrop':
      if (event.target === el) {
        app.modal = null;
        render();
      }
      break;
    case 'pick-role':
      app.setup.rolePref = el.dataset.role || 'random';
      render();
      break;
    case 'start-game':
      startNewGame({ mode: 'magpie' });
      break;
    case 'start-demo':
      startNewGame({ mode: 'demo' });
      break;
    case 'confirm-role': {
      if (!app.game || app.game.phase !== 'roleReveal') break;
      app.showRoleReveal = false;
      E.beginNight(app.game);
      render();
      void runGameLoop();
      break;
    }
    case 'open-notebook':
      if (app.game) {
        app.modal = 'notebook';
        render();
      }
      break;
    case 'request-exit':
      app.modal = 'exit';
      render();
      break;
    case 'confirm-exit':
      app.runId += 1;
      app.game = null;
      app.modal = null;
      app.prompt = null;
      app.loading = null;
      app.view = 'landing';
      render();
      showToast('你已离开圆桌。雾会记得你来过。');
      break;
    case 'pick-target': {
      const id = Number(el.dataset.id);
      if (app.prompt && Array.isArray(app.prompt.candidates) && app.prompt.candidates.includes(id)) {
        app.selected = id;
        render();
      }
      break;
    }
    case 'confirm-target':
      if (app.selected == null) {
        showToast('先选一位玩家，再确认。', 'info');
      } else {
        respondPrompt({ targetId: app.selected });
      }
      break;
    case 'prompt-skip':
      respondPrompt({ targetId: null });
      break;
    case 'prompt-continue':
      respondPrompt(null);
      break;
    case 'speech-submit': {
      const input = document.getElementById('speech-input');
      const value = String(input?.value ?? app.speechDraft ?? '').trim();
      if (!value) {
        showToast('至少说一句话，或者点“这轮先过”。', 'info');
        input?.focus();
        return;
      }
      respondPrompt({ text: [...value].slice(0, SPEECH_MAX).join('') });
      break;
    }
    case 'speech-pass':
      respondPrompt({ text: '这一轮我先过，听听大家怎么说。' });
      break;
    case 'witch-save':
      if (app.game?.potions.antidote) respondPrompt({ action: 'save' });
      break;
    case 'witch-none':
      respondPrompt({ action: 'none' });
      break;
    case 'witch-poison-toggle':
      if (app.game?.potions.poison) {
        app.witchPoison = !app.witchPoison;
        if (!app.witchPoison) app.selected = null;
        render();
      }
      break;
    case 'confirm-poison':
      if (app.selected == null) showToast('先选一位要毒杀的玩家。', 'info');
      else respondPrompt({ action: 'poison', targetId: app.selected });
      break;
    case 'rematch':
      startNewGame({ mode: app.game?.config.mode === 'demo' ? 'demo' : 'magpie' });
      break;
    case 'open-last-result':
      if (app.lastGame) {
        app.game = JSON.parse(JSON.stringify(app.lastGame));
        app.view = 'result';
        app.modal = null;
        app.prompt = null;
        app.loading = null;
        app.fatal = null;
        render();
      }
      break;
    default:
      break;
  }
}

appEl.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || !appEl.contains(el)) return;
  if (el.disabled) return;
  handleAction(el.dataset.action, el, event).catch((error) => {
    console.error('[mistveil] action error', error);
    showToast(`操作失败：${String(error?.message || error)}`, 'error');
  });
});

appEl.addEventListener('input', (event) => {
  if (event.target?.id === 'speech-input') {
    app.speechDraft = event.target.value;
    const count = document.getElementById('speech-count');
    if (count) count.textContent = `${app.speechDraft.length} / ${SPEECH_MAX}`;
  }
});

appEl.addEventListener('change', (event) => {
  if (event.target?.id === 'model-select') {
    app.setup.model = event.target.value;
    app.settings.model = event.target.value;
    saveSettings();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && app.modal) {
    app.modal = null;
    render();
    return;
  }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && app.prompt?.kind === 'speech') {
    appEl.querySelector('[data-action="speech-submit"]')?.click();
  }
});

window.__MISTVEIL__ = {
  get app() {
    return app;
  },
  get state() {
    return app.game;
  },
};

render();
void refreshStatus(false);

export { app };
