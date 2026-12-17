/**
 * 雾隐镇 · 多人桌（Windows 桌面版的主界面）
 * 房间走可配置的联机服务器；AI 的推理由每个成员自己的本机 Magpie 完成。
 */

import { icon, roleIcon } from './icons.js';
import { ROLE_DEFS } from './engine.js';
import { COUNT_MIN, COUNT_MAX, AI_ROSTER, compositionText, roleComposition } from './multi-config.js';
import { buildAgentPrompt, normalizeAgentResponse, fallbackAgentAction } from './multi-ai.js';
import { buildGameRecord, recordToMarkdown, safeFilename } from './game-record.js';

const appEl = document.getElementById('multi-app');
const toastRoot = document.getElementById('toast-root');
const LS_PREFS = 'mistveil.multi.prefs.v1';
const LS_SESSION = 'mistveil.multi.session.v1';

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch { return fallback; }
}

const prefs = readJson(LS_PREFS, {});
const params = new URLSearchParams(location.search);
const desktopConfig = window.mistveilDesktop || {};
const localPathDir = location.pathname.replace(/\/[^/]*$/, '');
const localApi = (pathname) => `${location.origin}${localPathDir}${pathname}`;

let A = {
  page: 'home',
  homeTab: params.get('room') ? 'join' : 'create',
  nickname: prefs.nickname || '',
  seatCount: Math.min(COUNT_MAX, Math.max(COUNT_MIN, Number(prefs.seatCount) || 9)),
  joinCode: (params.get('room') || '').toUpperCase(),
  preview: null,
  hubUrl: params.get('hub') || prefs.hubUrl || desktopConfig.roomServerUrl || `${location.origin}${localPathDir}`,
  magpieUrl: prefs.magpieUrl || desktopConfig.magpieUrl || 'http://127.0.0.1:3425',
  local: { loading: true, online: false, models: [], modelCount: 0, recommended: null },
  session: null,
  view: null,
  modal: null,
  aiDraftModel: '',
  roleRevealOpen: false,
  selected: null,
  activeTaskId: null,
  witchPoison: false,
  speechDraft: '',
  submitting: false,
  processing: new Set(),
  lastRevision: -1,
  networkBad: false,
};

let polling = false;

function esc(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hubBase = () => String(A.hubUrl || location.origin).trim().replace(/\/+$/, '');

function savePrefs() {
  try {
    localStorage.setItem(LS_PREFS, JSON.stringify({ nickname: A.nickname, seatCount: A.seatCount, hubUrl: A.hubUrl, magpieUrl: A.magpieUrl }));
  } catch {}
}

function saveSession(session) {
  A.session = session;
  try { localStorage.setItem(LS_SESSION, JSON.stringify(session)); } catch {}
}

function clearSession() {
  A.session = null;
  A.view = null;
  A.page = 'home';
  A.lastRevision = -1;
  A.roleRevealOpen = false;
  A.modal = null;
  try { localStorage.removeItem(LS_SESSION); } catch {}
}

function showToast(message, tone = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  el.innerHTML = `<span class="toast-ico">${icon(tone === 'error' ? 'info' : 'check')}</span><span>${esc(message)}</span>`;
  toastRoot.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-show'));
  setTimeout(() => { el.classList.remove('is-show'); setTimeout(() => el.remove(), 260); }, 3400);
}

function brandHtml() {
  return `<span class="brand"><span class="brand-seal" aria-hidden="true">狼</span><span class="brand-words"><b>雾隐镇</b><small>MISTVEIL</small></span></span>`;
}

function avatarHtml(seat, size = 'md') {
  return `<span class="avatar avatar-${size} seat-tone-${seat.id}" aria-hidden="true"><span>${esc(Array.from(seat.name || '?')[0])}</span></span>`;
}

function seatById(id) {
  return (A.view?.seats || []).find((s) => s.id === id) || null;
}

function privateSeat(seatId) {
  return (A.view?.privateSeats || []).find((s) => s.seatId === seatId) || null;
}

function localPill() {
  const attrs = `type="button" data-action="open-magpie" title="设置我的 Magpie 地址 · ${esc(A.magpieUrl)}"`;
  if (A.local.loading) return `<button ${attrs} class="m-pill is-idle"><span class="status-dot"></span>检查本地 Magpie…</button>`;
  if (A.local.online) return `<button ${attrs} class="m-pill is-online"><span class="status-dot"></span>本地 Magpie 已连接 · ${A.local.modelCount} 个模型 ${icon('info')}</button>`;
  return `<button ${attrs} class="m-pill is-offline"><span class="status-dot"></span>本机 Magpie 未连接 · 设置地址</button>`;
}

function defaultLocalModel() {
  const ms = A.local?.models || [];
  return ms.find((m) => m.id === A.local.recommended) || ms[0] || null;
}

function modelLabel(s) {
  const name = s?.modelName || s?.modelId || '未选模型';
  const id = s?.modelId || '';
  return `${esc(name)}${id && id !== name ? `<span class="mmodel-id"> · ${esc(id)}</span>` : ''}`;
}

async function hubRequest(pathname, { method = 'GET', body = null } = {}) {
  const res = await fetch(`${hubBase()}${pathname}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok || !data?.ok) {
    const err = new Error(data?.error?.message || `联机服务器没有响应（${res.status}）`);
    err.code = data?.error?.code || 'HTTP_ERROR';
    err.status = res.status;
    throw err;
  }
  return data;
}

async function command(type, payload = {}) {
  if (!A.session) throw new Error('尚未进入房间');
  const data = await hubRequest('/api/rooms/command', {
    method: 'POST',
    body: { code: A.session.roomCode, memberId: A.session.memberId, memberToken: A.session.memberToken, type, payload },
  });
  if (data.view) acceptView(data.view);
  return data;
}

function acceptView(view, force = false) {
  if (!view?.ok) return;
  if (A.view && view.revision < A.view.revision) return;
  const prevStatus = A.view?.status;
  const changed = force || !A.view || view.revision !== A.view.revision || view.status !== A.view.status;
  A.view = view;
  A.lastRevision = view.revision;
  if (view.status === 'lobby') A.page = 'lobby';
  else if (view.status === 'playing') {
    A.page = 'game';
    if (prevStatus !== 'playing' && view.you.seatId != null) A.roleRevealOpen = true;
  } else if (view.status === 'finished') {
    A.page = 'result';
    A.roleRevealOpen = false;
  }
  const humanTask = (view.tasks || []).find((t) => t.seatId === view.you.seatId) || null;
  const key = humanTask?.id || null;
  if (key !== A.activeTaskId) {
    A.activeTaskId = key;
    A.selected = null;
    A.witchPoison = false;
    A.speechDraft = '';
  }
  if (changed) render();
}

function render() {
  document.body.dataset.view = `multi-${A.page}`;
  const oldChronicle = document.getElementById('mchronicle');
  let stickBottom = true;
  let previousTop = 0;
  if (oldChronicle) {
    previousTop = oldChronicle.scrollTop;
    stickBottom = oldChronicle.scrollHeight - oldChronicle.scrollTop - oldChronicle.clientHeight <= 24;
  }
  if (A.page === 'lobby') appEl.innerHTML = renderLobby();
  else if (A.page === 'game') appEl.innerHTML = renderGame();
  else if (A.page === 'result') appEl.innerHTML = renderResult();
  else appEl.innerHTML = renderHome();
  afterRender(stickBottom, previousTop);
}

function afterRender(stickBottom = true, previousTop = 0) {
  const c = document.getElementById('mchronicle');
  if (c) c.scrollTop = stickBottom ? c.scrollHeight : Math.min(previousTop, c.scrollHeight);
  const modal = document.querySelector('#multi-app .modal-backdrop');
  if (modal) {
    (modal.querySelector('[data-autofocus]') || modal.querySelector('button'))?.focus({ preventScroll: true });
  }
}

/* ───────────────────────────── 首页 ───────────────────────────── */

function renderHome() {
  const online = A.local.online;
  const createTab = A.homeTab === 'create';
  let joinExtra = '';
  if (A.preview?.exists) {
    const p = A.preview;
    joinExtra = `<div class="mp-preview">
      <div><span class="kicker">找到了这张桌</span><strong>${esc(p.hostName)} 的房间</strong><span>${p.seatCount} 人局 · 已坐 ${p.filled} 人（真人 ${p.humans} / AI ${p.ai}） · ${p.canJoin ? '可加入' : '对局已开始'}</span></div>
      ${p.canJoin ? `<button type="button" class="btn btn-gold" data-action="join-room">加入这个房间 ${icon('arrow-right')}</button>` : ''}
    </div>`;
  }
  return `<div class="view landing mhome">
    <div class="landing-art" aria-hidden="true"></div><div class="landing-veil" aria-hidden="true"></div>
    <header class="landing-nav">
      ${brandHtml()}
      <nav class="mnav-right" aria-label="主导航">
        ${localPill()}
        <button type="button" class="nav-link" data-action="open-hub">联机服务器</button>
      </nav>
    </header>
    <main class="mhome-main">
      <section class="mhome-copy">
        <p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>多人联机版 · 各自的本机 Magpie</p>
        <h1 class="mhome-title">雾隐镇<span>多人桌</span></h1>
        <p class="mhome-en">MISTVEIL <i>·</i> BRING YOUR OWN AI</p>
        <p class="mhome-lede">把朋友请上桌，也可以把空位补成 AI。<br>九人、十二人、十八人——人数你来定。<br>每一个 AI 的脑子，来自不同人的本地 Magpie。</p>
        <div class="mhome-feats">
          <span>${icon('users')} 异地邀请码</span><span>${icon('sparkle')} 每人可补 AI</span><span>${icon('flame')} 一桌多模型</span>
        </div>
      </section>
      <section class="mhome-card panel">
        <div class="mtab-row">
          <button type="button" class="mtab ${createTab ? 'is-active' : ''}" data-action="home-tab" data-tab="create">创建房间</button>
          <button type="button" class="mtab ${!createTab ? 'is-active' : ''}" data-action="home-tab" data-tab="join">加入房间</button>
        </div>
        <label class="mfield"><span>你的称呼</span><input id="nickname-input" data-field="nickname" maxlength="16" autocomplete="nickname" placeholder="给自己起个名字" value="${esc(A.nickname)}" /></label>
        ${createTab ? `<div class="mcount-row">
            <button type="button" class="mstep" data-action="seatcount-minus" aria-label="减少人数">−</button>
            <div class="mcount"><strong>${A.seatCount}</strong><span>人局</span></div>
            <button type="button" class="mstep" data-action="seatcount-plus" aria-label="增加人数">+</button>
          </div>
          <p class="mcompose">${compositionText(A.seatCount)}</p>
          <p class="mfield-help">${icon('info')} 6–18 人都可以。角色会随人数自动配平，9 人仍是经典预女猎。</p>
          <button type="button" class="btn btn-gold btn-lg mhome-go" data-action="create-room">创建房间 ${icon('arrow-right')}</button>
          <p class="mfield-help">创建后你默认入座 1 号，可以随时离席或换座。</p>`
        : `<div class="mjoin-row"><input id="join-code-input" data-field="joincode" maxlength="6" autocomplete="off" placeholder="输入 6 位房间号" value="${esc(A.joinCode)}" /><button type="button" class="btn btn-ghost" data-action="preview-room">查找</button></div>
          ${joinExtra}
          <p class="mfield-help">${icon('info')} 向房主要 6 位邀请码。也可以直接打开邀请链接。</p>`}
        <div class="mhome-local ${online ? 'is-online' : 'is-offline'}">
          <span class="status-dot"></span>
          <div><strong>${online ? '这台电脑的 Magpie 已就绪' : '这台电脑的 Magpie 未连接'}</strong><span>${online ? `${A.local.modelCount} 个模型可用。你补的 AI 会用它们。` : '你仍然可以加入房间；轮到你补 AI 前请先打开 Magpie。'}</span></div>
        </div>
      </section>
    </main>
    <footer class="landing-foot"><span>雾隐镇 · 多人桌 · 6–18 人可调 · 房间跨地域</span><span class="foot-brand">BRING YOUR OWN LOCAL MAGPIE</span></footer>
    ${renderModal()}
  </div>`;
}

/* ───────────────────────────── 大厅 ───────────────────────────── */

function memberIsHostSeat(view, seatId) {
  const m = view.members.find((x) => x.isHost);
  return m && m.seatId === seatId;
}

function lobbySeatCard(view, s) {
  if (s.kind === 'empty') {
    return `<article class="mseat is-empty"><div class="mseat-top"><span class="mseat-no">${s.id}</span><span class="mseat-empty-mark">${icon('users')}</span></div><h3>空位</h3><p>邀请好友入座，或者补一个 AI</p><div class="mseat-actions"><button type="button" class="mseat-btn" data-action="claim-seat" data-seat="${s.id}">入座</button><button type="button" class="mseat-btn is-gold" data-action="open-add-ai" data-seat="${s.id}">${icon('sparkle')} 补 AI</button></div></article>`;
  }
  if (s.kind === 'human') {
    return `<article class="mseat is-human ${s.isYou ? 'is-you' : ''}"><div class="mseat-top"><span class="mseat-no">${s.id}</span><span class="mseat-flag">${memberIsHostSeat(view, s.id) ? '房主' : '真人'}</span></div><div class="mseat-who">${avatarHtml(s, 'md')}<div><h3>${esc(s.name)}</h3><p>${s.isYou ? '这是你的座位' : '真人玩家'}</p></div></div><div class="mseat-actions">${s.isYou ? `<button type="button" class="mseat-btn" data-action="leave-seat">离席</button>` : '<span class="mseat-note">占座中</span>'}</div></article>`;
  }
  return `<article class="mseat is-ai ${s.isOwnedAI ? 'is-own' : ''}"><div class="mseat-top"><span class="mseat-no">${s.id}</span><span class="mseat-flag is-ai">${icon('sparkle')} AI</span></div><div class="mseat-who">${avatarHtml(s, 'md')}<div><h3>${esc(s.name)} <small>${esc(s.title || '')}</small></h3><p class="mseat-model">${modelLabel(s)}</p></div></div><p class="mseat-owner">${icon('sparkle')} 由 ${esc(s.ownerName || '?')} 的本地 Magpie 驱动</p><div class="mseat-actions">${s.canEditAI ? `<button type="button" class="mseat-btn" data-action="open-edit-ai" data-seat="${s.id}">换模型</button><button type="button" class="mseat-btn is-danger" data-action="remove-ai" data-seat="${s.id}">移除</button>` : (s.isOwnedAI ? '' : '<span class="mseat-note">共享 AI</span>')}</div></article>`;
}

function renderFeed(view) {
  if (!view.feed?.length) return '<p class="mfield-help">这里会记下房间里的动静。</p>';
  return `<ul class="mfeed">${view.feed.slice(-8).reverse().map((f) => `<li>${esc(f.text)}</li>`).join('')}</ul>`;
}

function renderLobby() {
  const v = A.view;
  const empty = v.seats.filter((s) => s.kind === 'empty').length;
  const aiCount = v.seats.filter((s) => s.kind === 'ai').length;
  const humanCount = v.seats.filter((s) => s.kind === 'human').length;
  const isHost = v.you.isHost;
  const localOnline = A.local.online && (A.local.models?.length > 0);
  const comp = roleComposition(v.room.seatCount);
  const anyHuman = humanCount > 0;
  const steps = ['入夜', '天明', '发言', '表决'];
  return `<div class="view mlobby">
    <header class="game-top">
      ${brandHtml()}
      <div class="game-progress"><div class="progress-day"><span class="phase-chip">候场</span><span>房间 <b>${v.roomCode}</b></span></div><ol class="step-track">${steps.map((x, i) => `<li class="${i === 0 ? 'is-current' : ''}"><span>${i + 1}</span><b>${x}</b></li>`).join('')}</ol></div>
      <div class="game-top-actions"><button type="button" class="icon-btn" data-action="open-invite">${icon('users')}<span>邀请好友</span></button><button type="button" class="icon-btn" data-action="leave-room">${icon('close')}<span>离开</span></button></div>
    </header>
    <main class="mlobby-main">
      <div class="mlobby-heading"><p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>房间 ${v.roomCode} · 等待入席</p><h1>等朋友入座，<em>或把空位补成 AI。</em></h1><p>房主 <b>${esc(v.room.hostName)}</b> · ${v.room.seatCount} 人局 · ${humanCount} 真人 / ${aiCount} AI / ${empty} 空位</p><button type="button" class="btn btn-ghost" data-action="open-invite">${icon('users')} 复制邀请发给好友</button></div>
      <div class="mlobby-grid">
        <section class="mseat-grid" aria-label="座位">${v.seats.map((s) => lobbySeatCard(v, s)).join('')}</section>
        <aside class="mlobby-side">
          <section class="mside-card">
            <span class="kicker">${isHost ? '房主控制台' : '协作补位'}</span>
            <h2>${v.room.seatCount} 人局</h2>
            <div class="mcompose-row"><span class="mchip">狼人 ×${comp.wolves}</span><span class="mchip">平民 ×${comp.villagers}</span>${comp.gods.map((r) => `<span class="mchip">${ROLE_DEFS[r].name} ×1</span>`).join('')}</div>
            ${isHost ? `<div class="mcount-row small"><button type="button" class="mstep" data-action="lobby-count-minus" ${v.room.seatCount <= COUNT_MIN ? 'disabled' : ''} aria-label="减少人数">−</button><div class="mcount"><strong>${v.room.seatCount}</strong><span>人局</span></div><button type="button" class="mstep" data-action="lobby-count-plus" ${v.room.seatCount >= COUNT_MAX ? 'disabled' : ''} aria-label="增加人数">+</button></div><p class="mfield-help">你可以调整 6–18 人；减少人数要先把多出来的座位清空。</p>` : '<p class="mfield-help">房主可以调整人数。你在任何空位都可以补 AI。</p>'}
            <div class="mside-actions">
              ${empty > 0 ? `<button type="button" class="btn btn-ghost" data-action="fill-ai" ${localOnline ? '' : 'disabled'}>${icon('sparkle')} 一键补满空位（用我的 Magpie）</button>` : ''}
              ${isHost && anyHuman ? `<button type="button" class="btn btn-ghost" data-action="open-all-ai">${icon('sparkle')} 全桌设为 AI（观战）</button>` : ''}
              ${isHost ? `<button type="button" class="btn btn-gold btn-lg" data-action="start-game" ${empty > 0 ? 'disabled' : ''}>${empty > 0 ? `还有 ${empty} 个空位` : `开始游戏 ${icon('arrow-right')}`}</button>` : '<p class="mfield-help">等待房主开局…</p>'}
            </div>
            ${empty > 0 ? `<p class="mfield-help">${icon('info')} 空位可以点「补 AI」单独选择模型；AI 由点它的人本机 Magpie 驱动。</p>` : ''}
          </section>
          <section class="mside-card"><span class="kicker">房间动态</span>${renderFeed(v)}</section>
          <section class="mside-card mside-note"><span class="kicker">这台电脑</span><p class="mside-localline">${localOnline ? `${icon('check')} 本地 Magpie 在线 · ${A.local.modelCount} 个模型 · 你的 AI 会用它` : `${icon('info')} 本地 Magpie 未连接。你仍可入座；要补 AI 请先打开 Magpie 再刷新。`}</p><p class="mfield-help">${icon('info')} 每位成员可用自己不同的 Magpie 地址，不会用别人的模型；不同 AI 可选不同模型。</p><button type="button" class="mseat-btn" data-action="open-magpie">${icon('info')} 改我的 Magpie 地址 · ${esc(A.magpieUrl)}</button></section>
        </aside>
      </div>
    </main>
    ${renderModal()}
  </div>`;
}

/* ───────────────────────────── 游戏 ───────────────────────────── */

function stageLabel(kind) {
  return { wolf: '狼人行动', seer: '预言家查验', witch: '女巫用药', dawn: '天亮了', speech: '圆桌发言', vote: '放逐投票', voteResult: '票型揭晓', hunter: '猎人技能', gameover: '终局' }[kind] || '入夜';
}

function stageIndex(kind) {
  return { wolf: 0, seer: 0, witch: 0, hunter: 1, dawn: 1, speech: 2, vote: 3, voteResult: 3, gameover: 4 }[kind] ?? 0;
}

function toneOf(kind) {
  return ['dawn', 'hunter', 'gameover'].includes(kind) ? (kind === 'dawn' ? 'dawn' : 'day') : ['speech', 'vote', 'voteResult'].includes(kind) ? 'day' : 'night';
}

function renderGame() {
  const v = A.view;
  const stage = v.stage || { kind: 'wolf' };
  const idx = stageIndex(stage.kind);
  const steps = ['入夜', '天明', '发言', '表决'].map((label, i) => `<li class="${i < idx ? 'is-done' : i === idx ? 'is-current' : ''}"><span>${i + 1}</span><b>${label}</b></li>`).join('');
  return `<div class="view mgame" data-tone="${toneOf(stage.kind)}">
    <header class="game-top">
      ${brandHtml()}
      <div class="game-progress"><div class="progress-day"><span class="phase-chip">${stageLabel(stage.kind)}</span><span>第 <b>${v.round}</b> 天</span></div><ol class="step-track">${steps}</ol></div>
      <div class="game-top-actions"><button type="button" class="icon-btn" data-action="open-invite">${icon('users')}<span>${v.roomCode}</span></button>${v.you.isHost ? '' : `<button type="button" class="icon-btn" data-action="leave-room">${icon('close')}<span>离开</span></button>`}</div>
    </header>
    <main class="game-grid">
      <aside class="roster-col"><div class="col-head"><span>${v.room.seatCount} 人桌</span><small>${v.seats.filter((s) => s.alive).length} 在席</small></div><div class="roster">${v.seats.map((s) => gameSeatRow(v, s)).join('')}</div>${renderGameIdentity(v)}${renderManagedAI(v)}</aside>
      <section class="stage-col"><div class="stage tone-${toneOf(stage.kind)}"><div class="stage-backdrop" aria-hidden="true"><i></i><i></i><i></i></div>${renderGameStage(v)}</div></section>
      <aside class="chronicle-col"><div class="col-head"><span>夜谈手记</span><small>所有人可见</small></div><div class="chronicle" id="mchronicle">${renderChronicle(v)}</div></aside>
    </main>
    ${A.roleRevealOpen ? renderRoleReveal(v) : ''}
    ${renderModal()}
  </div>`;
}

function gameSeatRow(v, s) {
  const speaking = v.stage?.kind === 'speech' && v.speech && v.speech.order[v.speech.index] === s.id;
  let tag = '';
  if (!s.alive) tag = '<span class="seat-tag is-dead">离场</span>';
  else if (speaking) tag = '<span class="seat-tag is-speaking">发言中</span>';
  else if (s.isYou) tag = '<span class="seat-tag is-you">你</span>';
  else if (s.isOwnedAI) tag = '<span class="seat-tag is-wolf">托管</span>';
  else if (s.kind === 'ai') tag = '<span class="seat-tag">AI</span>';
  return `<div class="seat-item ${s.isYou ? 'is-human' : ''} ${!s.alive ? 'is-dead' : ''} ${speaking ? 'is-speaking' : ''}"><span class="seat-id">${s.id}</span>${avatarHtml(s, 'md')}<span class="seat-copy"><strong>${esc(s.isYou ? '你' : s.name)}</strong><small>${s.kind === 'ai' ? esc(s.title || 'AI') + ' · ' + esc(s.modelId || s.modelName || '') : esc(s.isYou ? '真人玩家' : s.title || '玩家')}</small></span>${tag}</div>`;
}

function renderGameIdentity(v) {
  const seat = v.you.seatId != null ? seatById(v.you.seatId) : null;
  const priv = v.you.seatId != null ? privateSeat(v.you.seatId) : null;
  if (!seat || !priv || seat.kind !== 'human') {
    return `<div class="my-card"><div class="my-card-head"><span>你的身份</span></div><div class="my-card-main"><span class="m-observer-ico">${icon('eye')}</span><div><strong>观战中</strong><span>你没有坐进这一局</span></div></div><p>你可以看公开时间线；AI 镇民会照着规则打完。</p></div>`;
  }
  const def = ROLE_DEFS[priv.role];
  return `<div class="my-card role-${priv.role}" style="--role-color:${def.color}"><div class="my-card-head"><span>你的底牌</span><span>${seat.alive ? '在席' : '已出局'}</span></div><div class="my-card-main">${roleIcon(priv.role)}<div><strong>${def.name}</strong><span>${def.campName} · ${def.title}</span></div></div><p>${esc(def.short)}</p></div>`;
}

function renderManagedAI(v) {
  const owned = (v.privateSeats || []).filter((s) => s.kind === 'ai');
  if (!owned.length) return '';
  return `<div class="mmanaged"><span class="kicker">你托管的 AI</span>${owned.map((p) => { const seat = seatById(p.seatId); return `<div class="mmanaged-row"><span>${p.seatId}号 ${esc(p.name)}</span><small>${modelLabel(seat)} · ${p.alive ? '在席' : '已出局'}</small></div>`; }).join('')}</div>`;
}

function renderLoadingStage(eyebrow, title, detail, iconName = 'moon') {
  return `<div class="stage-inner loading-state"><p class="stage-kicker">${eyebrow}</p><div class="orbit ${toneOf(A.view?.stage?.kind || '')}">${icon(iconName)}</div><h2 class="stage-title">${title}</h2><p class="stage-sub">${detail}</p><div class="thinking-row"><span></span><span></span><span></span><em>AI 正在思考</em></div></div>`;
}

function stageIntro(v) {
  const k = v.stage?.kind || '';
  if (k === 'wolf') return ['第 ' + v.round + ' 夜 · 狼人行动', '夜色沉沉，狼影低语。', '狼人正在暗处决定今夜的猎物…', 'wolf'];
  if (k === 'seer') return ['第 ' + v.round + ' 夜 · 预言家查验', '有人在借月光辨认面孔…', '预言家正在查验一位镇民的底牌。', 'eye'];
  if (k === 'witch') return ['第 ' + v.round + ' 夜 · 女巫用药', '药香在夜色里散开。', '女巫正在决定，今晚的药该落在谁身上…', 'flask'];
  if (k === 'speech') { const sid = v.stage.currentSpeakerId ?? v.speech?.order?.[v.speech?.index]; const s = seatById(sid); return ['第 ' + v.round + ' 天 · 圆桌发言', `${s?.name ?? '镇民'} 正在发言`, s?.kind === 'ai' ? `${s?.title || 'AI'} · ${s?.modelName || ''} · 正在组织发言…` : '正在听…', 'message']; }
  if (k === 'vote') return ['第 ' + v.round + ' 天 · 放逐投票', '所有人同时落笔…', '木牌被一张张扣进票匣。', 'vote'];
  if (k === 'hunter') return ['第 ' + v.round + ' 天 · 猎人技能', '有人缓缓举起了猎枪…', '倒下的人，还有最后一枪。', 'crosshair'];
  return ['第 ' + v.round + ' 天', '风穿过空椅。', '等待下一步…', 'moon'];
}

function renderGameStage(v) {
  const myTask = (v.tasks || []).find((t) => t.seatId === v.you.seatId) || null;
  if (myTask) return renderTask(v, myTask);
  const aiTask = (v.tasks || []).find((t) => seatById(t.seatId)?.kind === 'ai') || null;
  const k = v.stage?.kind;

  if (k === 'dawn') {
    const deaths = v.stage.deaths || [];
    const text = deaths.length ? `${deaths.map((id) => `${id}号 ${seatById(id)?.name || ''}`).join('、')} 倒牌` : '平安夜，无人离场';
    return `<div class="stage-inner notice-inner"><p class="stage-kicker">第 ${v.round} 天 · 天亮了</p><div class="notice-emblem">${icon(deaths.length ? 'skull' : 'sun')}</div><h2 class="stage-title">${text}</h2><p class="stage-sub">${deaths.length ? '晨雾漫过门槛。昨夜，有人没能醒来。' : '晨雾漫过门槛。昨夜，无人离场。'}</p><div class="thinking-row"><span></span><span></span><span></span><em>马上进入圆桌发言…</em></div></div>`;
  }
  if (k === 'voteResult') {
    return renderVoteBoard(v);
  }
  if (aiTask) {
    const s = seatById(aiTask.seatId);
    const line = stageIntro(v);
    return renderLoadingStage(line[0], `${s?.name || 'AI'} 正在思考`, `${s?.title || 'AI'} · ${s?.modelName || ''} · 由 ${s?.ownerName || ''} 的本地 Magpie 驱动`, line[3]);
  }
  const line = stageIntro(v);
  return renderLoadingStage(line[0], line[1], line[2], line[3]);
}

function taskEyebrow(v, task) {
  if (task.kind === 'wolf') return `第 ${v.round} 夜 · 狼人行动`;
  if (task.kind === 'seer') return `第 ${v.round} 夜 · 预言家查验`;
  if (task.kind === 'witch') return `第 ${v.round} 夜 · 女巫行动`;
  if (task.kind === 'speech') return `第 ${v.round} 天 · 圆桌发言`;
  if (task.kind === 'vote') return `第 ${v.round} 天 · 放逐投票`;
  if (task.kind === 'hunter') return `第 ${v.round} 天 · 猎人技能`;
  return '';
}

function targetGrid(v, ids) {
  return `<div class="target-grid ${ids.length <= 4 ? 'is-small' : ''}">${ids.map((id) => { const s = seatById(id); const sel = A.selected === id; return `<button type="button" class="target-tile ${sel ? 'is-selected' : ''}" data-action="pick-target" data-id="${id}" aria-pressed="${sel}" aria-label="选择 ${id}号 ${esc(s?.name || '')}">${avatarHtml(s, 'lg')}<span class="target-name">${esc(s?.name || '')}</span><span class="target-seat">${id}号 · ${esc(s?.title || '玩家')}</span>${sel ? `<span class="target-check">${icon('check')}</span>` : ''}</button>`; }).join('')}</div>`;
}

function renderTask(v, task) {
  const priv = privateSeat(task.seatId);
  const seat = seatById(task.seatId);
  if (!seat || !priv) return '';
  if (task.kind === 'speech') {
    return `<div class="stage-inner prompt-inner speech-prompt"><p class="stage-kicker">${taskEyebrow(v, task)}</p><h2 class="stage-title">轮到你发言了。</h2><p class="stage-sub">所有镇民都听着。你可以分析局势、表达怀疑——或者，讲一个无懈可击的故事。</p><div class="speech-compose"><textarea id="speech-input" maxlength="360" placeholder="例：我是好人。昨晚的信息还不够，我先说说对…的看法…" aria-label="你的发言">${esc(A.speechDraft)}</textarea><div class="speech-compose-foot"><span id="speech-count">${A.speechDraft.length} / 360</span><span>${icon('message')} 所有镇民都会听到并记住</span></div></div><div class="prompt-actions"><button type="button" class="btn btn-ghost" data-action="speech-pass">这轮先过</button><button type="button" class="btn btn-gold" data-action="speech-submit">发言完毕 ${icon('arrow-right')}</button></div></div>`;
  }
  if (task.kind === 'witch') {
    const victim = seatById(task.victimId);
    const potions = priv.potions || { antidote: false, poison: false };
    return `<div class="stage-inner prompt-inner witch-prompt"><p class="stage-kicker">${taskEyebrow(v, task)}</p><h2 class="stage-title">今晚倒牌的，是 <span class="gold">${task.victimId}号 ${esc(victim?.name || '')}</span></h2><p class="stage-sub">${potions.antidote ? '解药泛着微光，毒药在暗处作响。' : '解药瓶已经空了。'}你只能从药囊里取出一瓶药。</p><div class="potion-row"><div class="potion ${potions.antidote ? 'is-ready' : 'is-spent'}"><span class="potion-icon">${icon('flask')}</span><div><small>解药</small><strong>${potions.antidote ? '还在' : '已用尽'}</strong></div></div><div class="potion ${potions.poison ? 'is-ready' : 'is-spent'}"><span class="potion-icon">${icon('flask')}</span><div><small>毒药</small><strong>${potions.poison ? '还在' : '已用尽'}</strong></div></div></div><div class="witch-actions"><button type="button" class="btn ${potions.antidote ? 'btn-gold' : 'btn-ghost'}" data-action="witch-save" ${potions.antidote ? '' : 'disabled'}>${icon('flask')} 使用解药 · 救下 ${esc(victim?.name || '')}</button><button type="button" class="btn ${A.witchPoison ? 'btn-gold' : 'btn-ghost'}" data-action="witch-poison-toggle" ${potions.poison ? '' : 'disabled'}>${icon('flask')} ${A.witchPoison ? '收起毒药' : '使用毒药'}</button><button type="button" class="btn btn-ghost" data-action="witch-none">收起药囊 · 按兵不动</button></div>${A.witchPoison ? `<div class="witch-poison-panel"><div class="prompt-aside">${icon('info')} 选择要毒杀的存活玩家——不包括你自己。</div>${targetGrid(v, task.allowedTargets)}<div class="prompt-actions"><button type="button" class="btn btn-danger" data-action="confirm-poison" ${A.selected == null ? 'disabled' : ''}>毒杀 ${A.selected != null ? `${A.selected}号 ${esc(seatById(A.selected)?.name || '')}` : '…'}</button></div></div>` : ''}</div>`;
  }
  const configs = {
    wolf: { title: '狼群今夜要袭击谁？', sub: '每位狼人各自提名，多数目标胜出；平票随机。', confirm: '提出我的刀法', allowSkip: false, footer: priv.teammateIds?.length ? `你的狼队友：${priv.teammateIds.map((id) => `${id}号 ${seatById(id)?.name || ''}`).join('、')}` : '你是唯一的狼人。' },
    seer: { title: '今晚，你想看穿谁？', sub: '选择一名存活玩家。你会得知他属于狼人，还是好人。', confirm: '凝望他的眼睛', allowSkip: false, footer: priv.seerChecks?.length ? `已查验：${priv.seerChecks.map((c) => `${c.targetId}号`).join('、')}` : '已查验：无' },
    vote: { title: '这一票，你投向谁？', sub: '被放逐者将离开圆桌。你相信谁的话，又愿意为哪句话负责？', confirm: '投出这一票', allowSkip: true, skip: '弃票' },
    hunter: { title: '你倒下了，但枪还在手里。', sub: '你可以开枪带走一名存活玩家，也可以放下猎枪，让他们继续。', confirm: '扣下扳机', allowSkip: true, skip: '放下猎枪' },
  };
  const c = configs[task.kind];
  return `<div class="stage-inner prompt-inner"><p class="stage-kicker">${taskEyebrow(v, task)}</p><h2 class="stage-title">${c.title}</h2><p class="stage-sub">${c.sub}</p>${c.footer ? `<div class="prompt-aside">${icon('info')} ${esc(c.footer)}</div>` : ''}${targetGrid(v, task.allowedTargets)}<div class="prompt-actions">${c.allowSkip ? `<button type="button" class="btn btn-ghost" data-action="prompt-skip">${c.skip}</button>` : ''}<button type="button" class="btn btn-gold" data-action="confirm-target" ${A.selected == null ? 'disabled' : ''}>${c.confirm} ${icon('arrow-right')}</button></div></div>`;
}

function renderVoteBoard(v) {
  const vote = v.vote;
  if (!vote) return renderLoadingStage('第 ' + v.round + ' 天 · 票型揭晓', '木牌落定。', '', 'vote');
  const max = Math.max(0, ...Object.values(vote.tally));
  const rows = Object.entries(vote.tally).map(([id, count]) => ({ id: Number(id), count })).sort((a, b) => b.count - a.count || a.id - b.id).map(({ id, count }) => {
    const s = seatById(id); const voters = vote.ballots.filter((b) => b.targetId === id).map((b) => `${b.voterId}号`);
    return `<div class="vote-row ${vote.exiledId === id ? 'is-exiled' : ''}"><div class="vote-row-top"><span class="vote-who"><b>${id}号</b> ${esc(s?.name || '')}</span><span class="vote-count">${count} 票</span></div><div class="vote-bar"><i style="width:${max ? (count / max) * 100 : 0}%"></i></div><div class="vote-voters">${voters.map((x) => `<span class="vote-chip">${esc(x)}</span>`).join('')}</div></div>`;
  }).join('');
  const verdict = vote.exiledId != null ? `<span class="gold">${vote.exiledId}号 ${esc(seatById(vote.exiledId)?.name || '')}</span> 被放逐。` : vote.tie ? '平票。本轮无人被放逐。' : '无人投票，这一轮没有人被放逐。';
  return `<div class="stage-inner prompt-inner vote-result"><p class="stage-kicker">第 ${v.round} 天 · 票型揭晓</p><h2 class="stage-title">木牌落定。</h2><div class="vote-board">${rows || '<p class="vote-empty">无人得票。</p>'}</div><p class="vote-verdict">${verdict}</p><div class="thinking-row"><span></span><span></span><span></span><em>即将继续…</em></div></div>`;
}

function renderChronicle(v) {
  if (!v.transcript?.length) return `<div class="chron-empty"><span class="chron-empty-seal">${icon('message')}</span><p>夜色还未开口。</p><small>天亮之后，每句话都会记在这里。</small></div>`;
  const out = [];
  for (const e of v.transcript) {
    if (e.kind === 'order') out.push(`<div class="chron-order"><span>${icon('message')} 第 ${e.round} 天 · 发言顺序</span><div>${e.order.map((id) => `<b>${id}号 ${esc(seatById(id)?.name || '')}</b>`).join('<i>›</i>')}</div></div>`);
    else if (e.kind === 'dawn') out.push(`<div class="chron-dawn"><span class="chron-dawn-ico">${icon(e.deaths?.length ? 'skull' : 'sun')}</span><div><span>第 ${e.round} 天 · 天亮了</span><p>${e.deaths?.length ? `昨夜，${e.deaths.map((id) => `${id}号 ${esc(seatById(id)?.name || '')}`).join('、')} 倒牌。` : '平安夜，无人离场。'}</p></div></div>`);
    else if (e.kind === 'speech') { const s = seatById(e.speakerId); out.push(`<article class="chron-speech ${s?.isYou ? 'is-human' : ''}"><div class="chron-speech-head">${s ? avatarHtml(s, 'sm') : ''}<div><strong>${esc(s?.name || '?')}</strong><span>${e.speakerId}号 · ${esc(s?.title || '')}</span></div></div><p>${esc(e.text)}</p></article>`); }
    else if (e.kind === 'vote') out.push(`<div class="chron-vote"><span>${icon('vote')} 第 ${e.round} 天 · 放逐投票</span><p>${e.exiledId != null ? `<b class="vote-out-exiled">${e.exiledId}号 ${esc(seatById(e.exiledId)?.name || '')} 被放逐</b>` : e.tie ? '<b class="vote-out-tie">平票，无人被放逐</b>' : '<b>无人被放逐</b>'}</p></div>`);
    else if (e.kind === 'hunter') out.push(`<div class="chron-hunter"><span>${icon('crosshair')} 猎人技能</span><p>${e.targetId == null ? `${e.hunterId}号 ${esc(seatById(e.hunterId)?.name || '')} 放下了猎枪。` : `${e.hunterId}号 ${esc(seatById(e.hunterId)?.name || '')} 开枪带走了 ${e.targetId}号 ${esc(seatById(e.targetId)?.name || '')}。`}</p></div>`);
  }
  return out.join('');
}

function renderRoleReveal(v) {
  const seat = seatById(v.you.seatId);
  const priv = privateSeat(v.you.seatId);
  if (!seat || !priv) return '';
  const def = ROLE_DEFS[priv.role];
  const tips = def.tips.map((t) => `<li>${icon('check')}<span>${esc(t)}</span></li>`).join('');
  return `<div class="role-reveal" role="dialog" aria-modal="true" aria-labelledby="multi-reveal-title"><div class="role-reveal-back"></div><div class="role-card role-${priv.role}" style="--role-color:${def.color}"><div class="role-card-top"><span>雾隐镇 · 多人桌 · 第 ${v.round} 天</span><span>房间 ${esc(v.roomCode)}</span></div><div class="role-sigil">${roleIcon(priv.role)}</div><p class="role-card-kicker">你的底牌是</p><h1 id="multi-reveal-title">${def.name}</h1><p class="role-card-title">${def.title} · ${def.campName}</p><p class="role-card-desc">${esc(def.description)}</p><ul class="role-tips">${tips}</ul><p class="role-card-warn">${icon('eye')} 别让任何人看见这张牌。</p><button type="button" class="btn btn-gold btn-lg" data-action="role-ack">收好身份，继续 ${icon('arrow-right')}</button></div></div>`;
}

/* ───────────────────────────── 终局 ───────────────────────────── */

function renderResult() {
  const v = A.view;
  const w = v.winner || { side: 'good', reason: '' };
  const me = v.seats.find((s) => s.isYou);
  let meLine = '<span>观战中</span><strong>你没有入座这一局</strong>';
  let won = false;
  if (me && me.role) {
    const d = ROLE_DEFS[me.role]; won = d.camp === w.side;
    meLine = `<span>你的底牌 · ${d.name}</span><strong>${won ? '你赢了这一夜。' : '这一夜，你输了。'}</strong>`;
  }
  const cards = v.seats.map((s) => { const d = ROLE_DEFS[s.role]; return `<article class="reveal-card role-${s.role} ${s.isYou ? 'is-you' : ''} ${s.alive ? '' : 'is-dead'}" style="--role-color:${d.color}"><div class="reveal-card-head">${avatarHtml(s, 'md')}<div><strong>${esc(s.name)}</strong><span>${s.id}号 · ${esc(s.title || '玩家')}</span></div>${s.isYou ? '<em>你的底牌</em>' : ''}</div><div class="reveal-role">${roleIcon(s.role)}<span>${d.name}</span><small>${d.campName}</small></div><p>${s.alive ? '活到了最后' : `第 ${s.deathRound ?? '?'} 天离场`}</p>${s.kind === 'ai' ? `<div class="reveal-model">${modelLabel(s)}</div>` : ''}</article>`; }).join('');
  const memories = (v.memories || []).map((m) => { const s = seatById(m.seatId); return `<blockquote class="memory-card"><p>“${esc(m.text)}”</p><footer><strong>${esc(s?.name || '')}</strong><span>${m.seatId}号 · ${s ? ROLE_DEFS[s.role].name : ''}</span></footer></blockquote>`; }).join('') || '<p class="reveal-empty">这一局的 AI 镇民把秘密带进了雾里。</p>';
  const actionButtons = v.you.isHost ? `<button type="button" class="btn btn-gold btn-lg" data-action="rematch">${icon('refresh')} 再来一局</button><button type="button" class="btn btn-ghost btn-lg" data-action="reopen-lobby">${icon('users')} 回到大厅</button>` : '<span class="mfield-help">等待房主再开一局…</span>';
  return `<div class="view result result-${w.side} mresult"><div class="result-atmosphere"></div><header class="shell-nav">${brandHtml()}<button type="button" class="nav-link" data-action="leave-room">${icon('arrow-left')} 离开房间</button></header><main class="result-main"><section class="result-hero"><p class="eyebrow eyebrow-gold"><span class="eyebrow-rule"></span>${icon('crown')} ${v.room.seatCount} 人局 · 第 ${v.round} 天 · 终局</p><h1 class="result-verdict"><span>${w.side === 'good' ? '好人阵营' : '狼人阵营'}</span>胜利</h1><p class="result-reason">${esc(w.reason || '')}</p><div class="result-you ${won ? 'is-win' : 'is-lose'}">${meLine}</div></section><section class="result-section"><div class="section-title"><span class="kicker">THE REVEAL</span><h2>底牌揭晓</h2></div><div class="reveal-grid mreveal-grid">${cards}</div></section><section class="result-section result-split"><div class="result-recap"><div class="section-title"><span class="kicker">THE NIGHT LOG</span><h2>这一夜发生了什么</h2></div><div class="result-chronicle">${renderChronicle(v)}</div></div><div class="result-memories"><div class="section-title"><span class="kicker">AFTER DARK</span><h2>AI 镇民的私语</h2></div><div class="memory-grid">${memories}</div></div></section><div class="result-actions">${actionButtons}<button type="button" class="btn btn-ghost btn-lg" data-action="open-export">${icon('scroll')} 导出整盘记录</button><button type="button" class="text-btn" data-action="leave-room">离开房间</button></div></main>${renderModal()}</div>`;
}

/* ───────────────────────────── 弹窗 ───────────────────────────── */

function renderModal() {
  if (!A.modal) return '';
  const type = A.modal.type || A.modal;
  let body = '';
  if (type === 'ai') body = renderAIModal();
  else if (type === 'invite') body = renderInviteModal();
  else if (type === 'hub') body = renderHubModal();
  else if (type === 'magpie') body = renderMagpieModal();
  else if (type === 'export') body = renderExportModal();
  else if (type === 'allai') body = renderAllAIModal();
  else if (type === 'rules') body = renderHelpModal();
  if (!body) return '';
  return `<div class="modal-backdrop" data-action="modal-backdrop">${body}</div>`;
}

function modalShell(title, kicker, inner, cls = '') {
  return `<section class="modal ${cls}" role="dialog" aria-modal="true" aria-labelledby="mm-title"><button type="button" class="modal-x" data-action="close-modal" aria-label="关闭" data-autofocus>${icon('close')}</button><div class="modal-head"><span class="kicker">${kicker}</span><h2 id="mm-title">${title}</h2></div>${inner}</section>`;
}

function renderAIModal() {
  const seatId = A.modal.seatId;
  const edit = A.modal.edit;
  const persona = AI_ROSTER[seatId - 1] || { name: 'AI', title: '' };
  const models = A.local?.models || [];
  if (!models.length) return modalShell('本机 Magpie 未连接', '补 AI', `<p class="modal-copy">你还没有可用的本地模型。请先打开这台电脑上的 Magpie，再回到房间刷新状态。</p><div class="modal-actions"><button type="button" class="btn btn-gold" data-action="close-modal">知道了</button></div>`);
  const current = A.aiDraftModel || (edit ? seatById(seatId)?.modelId : '') || defaultLocalModel()?.id || models[0].id;
  const options = [...models].sort((a, b) => Number(b.id === A.local.recommended) - Number(a.id === A.local.recommended)).map((m) => `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.display_name)}${m.id === A.local.recommended ? ' · 推荐' : ''} — ${esc(m.id)}</option>`).join('');
  return modalShell(edit ? `给「${esc(persona.name)}」换一个模型` : `在 ${seatId} 号位补一个 AI`, edit ? '更换 AI 模型' : '补 AI · 用我的本机 Magpie', `<div class="mai-preview">${avatarHtml({ id: seatId, name: persona.name }, 'lg')}<div><strong>${esc(persona.name)}</strong><span>${esc(persona.title)} · ${esc(persona.persona)}</span></div></div><label class="mfield"><span>从我的本地 Magpie 选模型</span><select id="ai-model-select" class="select">${options}</select></label><p class="mfield-help">${icon('info')} 只有这台电脑的 Magpie 会为它生成发言、投票与夜行。不同座位可以选不同模型。${edit ? '' : '补位后也可随时更换。'}</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="button" class="btn btn-gold" data-action="confirm-ai">${edit ? '保存模型' : '确认补 AI'} ${icon('arrow-right')}</button></div>`, 'modal-notebook');
}

function inviteText(v) {
  const link = `${hubBase()}/multi.html?room=${v.roomCode}`;
  return `【雾隐镇 · 多人桌】${v.room.hostName} 邀请你入席\n房间号：${v.roomCode}\n在《雾隐镇》桌面端点「加入房间」输入房间号，或打开：${link}`;
}

function renderInviteModal() {
  const v = A.view;
  if (!v) return '';
  return modalShell('把这张桌子发给朋友', '邀请好友', `<div class="minvite-code"><span>房间号</span><strong>${v.roomCode}</strong><span>让好友在首页「加入房间」里输入</span></div><textarea id="invite-text" class="mtextarea" readonly>${esc(inviteText(v))}</textarea><p class="mfield-help">${icon('info')} 异地好友需要能访问同一个「联机服务器」；若你们不在同一台电脑，请先在首页右上角「联机服务器」填入公网地址。</p><div class="modal-actions"><button type="button" class="btn btn-gold" data-action="copy-invite">复制邀请 ${icon('check')}</button><button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button></div>`,'modal-notebook');
}

function renderHubModal() {
  return modalShell('联机服务器', '异地联机', `<p class="modal-copy">房间状态由这个地址上的联机服务协调。所有人要填同一个地址，且你的电脑能访问它。默认使用当前本机服务；异地游玩请填公网部署地址（https:// 或 http://）。</p><label class="mfield"><span>服务器地址</span><input id="hub-url-input" class="select" value="${esc(A.hubUrl)}" placeholder="https://your-room-hub.example.com" /></label><p class="mfield-help">${icon('info')} 自己的 Magpie 仍然是各自的 <code>127.0.0.1:3425</code>，不会因为换联机服务器而改变。</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="button" class="btn btn-gold" data-action="save-hub">保存地址</button></div>`, 'modal-notebook');
}

function renderMagpieModal() {
  return modalShell('我的本地 Magpie', '每个人可以不一样', `<p class="modal-copy">每个成员用自己的电脑上的 Magpie 地址。这里的设置只保存在这台电脑，不会发给房间里的其他人。</p><label class="mfield"><span>Magpie 网关地址</span><input id="magpie-url-input" class="select" value="${esc(A.magpieUrl)}" placeholder="http://127.0.0.1:3425" /></label><p class="mfield-help">${icon('info')} 支持本机或局域网地址，例如 <code>http://127.0.0.1:3425</code>、<code>http://192.168.1.20:3425</code>。默认端口 3425。保存后会立即重新检测并刷新可用模型。</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="button" class="btn btn-gold" data-action="save-magpie">保存并重连</button></div>`, 'modal-notebook');
}

function renderExportModal() {
  const v = A.view;
  if (!v || v.status !== 'finished') return '';
  let record;
  try { record = buildGameRecord(v, { exportedBy: v.you.nickname }); } catch { return ''; }
  const text = recordToMarkdown(record);
  const snippet = text.split('\n').slice(0, 22).join('\n');
  const rounds = record.rounds.length;
  return modalShell('导出整盘记录', 'EXPORT · 完整复盘',
    `<p class="modal-copy">导出这份<b>已结束</b>对局的完整记录：全部座次与底牌、每一夜的狼人提名/刀口/查验/女巫用药、每一次发言、放逐票型、猎人技能和 AI 私语。</p>
     <div class="mexport-stats"><span>${record.room.seatCount} 人局</span><span>${rounds} 轮</span><span>${record.players.length} 个座次</span><span>${record.aiMemories.length} 条 AI 私语</span></div>
     <pre class="mexport-preview">${esc(snippet)}${text.split('\n').length > 22 ? '\n…' : ''}</pre>
     <div class="modal-actions mexport-actions"><button type="button" class="btn btn-gold" data-action="export-record-md">${icon('scroll')} 下载 Markdown (.md)</button><button type="button" class="btn btn-ghost" data-action="export-record-json">${icon('notebook')} 下载 JSON (.json)</button><button type="button" class="btn btn-ghost" data-action="copy-record-md">${icon('copy')} 复制 Markdown</button></div>`,
    'modal-notebook');
}

function exportRecord() {
  const v = A.view;
  if (!v || v.status !== 'finished') throw new Error('只有终局才能导出整盘记录');
  return buildGameRecord(v, { exportedBy: v.you.nickname });
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function renderAllAIModal() {
  return modalShell('全桌设为 AI 观战局？', '一键全人机', `<p class="modal-copy">这一操作会把所有真人席位改为 AI（由你的本地 Magpie 驱动），所有真人（包括你）转为观战。原有 AI 的模型保持各自的选择。</p><p class="modal-copy">想自己下场玩，请在空位点「入座」即可。</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">再想想</button><button type="button" class="btn btn-gold" data-action="confirm-all-ai">全设 AI · 开始观战</button></div>`, 'modal-exit');
}

function renderHelpModal() {
  return modalShell('多人桌怎么玩', '镇规', `<ul class="mhelplist"><li><b>建房间</b>：选 6–18 人 → 创建 → 复制邀请。</li><li><b>拉好友</b>：好友打开桌面端，首页「加入房间」输入 6 位房间号。</li><li><b>补 AI</b>：任何空位点「补 AI」，可以选你本地 Magpie 的任意模型；房主和受邀好友都能补。</li><li><b>全人机</b>：房主可在座位面板「全桌设为 AI（观战）」，或自己离席再补满空位。</li><li><b>各自 Magpie</b>：谁补的 AI 就用谁这台电脑上的本地 Magpie；不同座位可混用不同模型。每个人可在首页/大厅点自己的 Magpie 状态，设置不同的网关地址（本机或局域网）。</li><li><b>隐藏信息</b>：AI 的底牌只在它自己的推理里；别人只看到公开记录。</li></ul><p class="mfield-help">9 人局沿用经典 3 狼 3 民 预女猎；人数变化会自动配平狼 / 民 / 神。<br><b>v2.3 屠城规则：</b>所有狼人出局 → 好人胜；所有好人出局 → 狼人胜（不屠边、不绑票——好人误投一次也能翻盘）。</p><div class="modal-actions"><button type="button" class="btn btn-gold" data-action="close-modal">知道了</button></div>`, 'modal-rules');
}

/* ───────────────────────────── 本地 Magpie 与轮询 ───────────────────────────── */

async function refreshLocalStatus() {
  try {
    const res = await fetch(`${localApi('/api/magpie/status')}?gateway=${encodeURIComponent(A.magpieUrl)}`, { cache: 'no-store' });
    const data = await res.json();
    A.local = { loading: false, online: Boolean(data.online), models: data.models || [], modelCount: data.modelCount || 0, recommended: data.recommended || null };
  } catch {
    A.local = { loading: false, online: false, models: [], modelCount: 0, recommended: null };
  }
  if (['home', 'lobby'].includes(A.page)) render();
}

async function callLocalChat(prompt, modelId) {
  const res = await fetch(localApi('/api/magpie/chat'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelId, gateway: A.magpieUrl, messages: prompt.messages, temperature: prompt.temperature, max_tokens: prompt.max_tokens, response_format: { type: 'json_object' } }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error?.message || '本机 Magpie 请求失败');
  return data.content || '';
}

async function submitTask(taskId, action) {
  const data = await hubRequest('/api/rooms/command', {
    method: 'POST',
    body: { code: A.session.roomCode, memberId: A.session.memberId, memberToken: A.session.memberToken, type: 'action', payload: { taskId, action } },
  });
  if (data.view) acceptView(data.view);
}

async function processAITask(view, task) {
  const seat = seatById(task.seatId);
  if (!seat) return;
  let normalized = null;
  for (let attempt = 0; attempt < 2 && !normalized; attempt += 1) {
    try {
      const prompt = buildAgentPrompt(view, task);
      const content = await callLocalChat(prompt, seat.modelId);
      normalized = normalizeAgentResponse(view, task, content);
      if (normalized) break;
    } catch (error) {
      if (attempt === 1) console.warn('[multi] local Magpie fail', error?.message || error);
    }
    await sleep(300);
  }
  if (!normalized) normalized = fallbackAgentAction(view, task);
  try {
    await submitTask(task.id, normalized);
  } catch (error) {
    console.warn('[multi] submit AI action failed', error);
  }
}

function autoProcess(view) {
  for (const task of view.tasks || []) {
    const seat = view.seats.find((s) => s.id === task.seatId);
    if (seat?.kind !== 'ai') continue;
    if (A.processing.has(task.id)) continue;
    A.processing.add(task.id);
    void processAITask(view, task).finally(() => A.processing.delete(task.id));
  }
}

async function pollOnce() {
  if (!A.session || polling) return;
  polling = true;
  const snapshot = { ...A.session };
  try {
    const q = new URLSearchParams({ code: snapshot.roomCode, memberId: snapshot.memberId, token: snapshot.memberToken });
    const res = await fetch(`${hubBase()}/api/rooms/state?${q}`);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      if (res.status === 404 || res.status === 401) {
        clearSession();
        showToast('这个房间已失效，或本机的玩家凭证已过期。', 'error');
        render();
      }
      return;
    }
    if (A.session?.roomCode !== snapshot.roomCode || A.session.memberId !== snapshot.memberId) return;
    acceptView(data);
    autoProcess(A.view);
  } catch {
    A.networkBad = true;
  } finally {
    polling = false;
  }
}

async function previewRoom(showError = true) {
  const code = String(A.joinCode || '').trim().toUpperCase();
  A.joinCode = code;
  if (!code) { if (showError) showToast('先输入房间号。'); return; }
  try {
    const data = await hubRequest(`/api/rooms/preview?code=${encodeURIComponent(code)}`);
    A.preview = data;
    if (!data.exists) { if (showError) showToast('没有找到这个房间，请确认邀请码。', 'error'); }
    render();
  } catch (error) {
    if (showError) showToast(error.message, 'error');
  }
}

async function createRoom() {
  const nickname = A.nickname.trim();
  if (!nickname) { showToast('先给自己起个称呼。'); return; }
  try {
    const data = await hubRequest('/api/rooms', { method: 'POST', body: { nickname, seatCount: A.seatCount } });
    savePrefs();
    saveSession({ hubUrl: hubBase(), roomCode: data.roomCode, memberId: data.memberId, memberToken: data.memberToken, nickname });
    acceptView(data.view, true);
    showToast(`房间已创建 · 房间号 ${data.roomCode}`, 'success');
  } catch (error) { showToast(error.message || '创建房间失败', 'error'); }
}

async function joinRoom() {
  const nickname = A.nickname.trim();
  if (!nickname) { showToast('先给自己起个称呼。'); return; }
  try {
    const data = await hubRequest('/api/rooms/join', { method: 'POST', body: { code: A.joinCode, nickname } });
    savePrefs();
    saveSession({ hubUrl: hubBase(), roomCode: data.roomCode, memberId: data.memberId, memberToken: data.memberToken, nickname });
    acceptView(data.view, true);
    showToast(`已加入房间 ${data.roomCode}`, 'success');
  } catch (error) { showToast(error.message || '加入房间失败', 'error'); }
}

async function doCommand(type, payload) {
  try {
    await command(type, payload);
    return true;
  } catch (error) {
    showToast(error.message || '操作失败', 'error');
    return false;
  }
}

function openAIModal(seatId, edit) {
  if (!A.local.online || !A.local.models?.length) { showToast('你的本地 Magpie 未连接或没有可用模型。请先打开 Magpie。', 'error'); return; }
  A.aiDraftModel = edit ? seatById(seatId)?.modelId || '' : (defaultLocalModel()?.id || '');
  A.modal = { type: 'ai', seatId, edit };
  render();
}

async function handleAction(action, el, event) {
  if (action !== 'modal-backdrop' && event?.target) { /* normal click */ }
  switch (action) {
    case 'home-tab': A.homeTab = el.dataset.tab; A.preview = null; render(); break;
    case 'seatcount-minus': A.seatCount = Math.max(COUNT_MIN, A.seatCount - 1); savePrefs(); render(); break;
    case 'seatcount-plus': A.seatCount = Math.min(COUNT_MAX, A.seatCount + 1); savePrefs(); render(); break;
    case 'create-room': await createRoom(); break;
    case 'preview-room': await previewRoom(true); break;
    case 'join-room': await joinRoom(); break;
    case 'open-hub': A.modal = { type: 'hub' }; render(); break;
    case 'open-magpie': A.modal = { type: 'magpie' }; render(); break;
    case 'open-export': if (A.view?.status === 'finished') { A.modal = { type: 'export' }; render(); } break;
    case 'export-record-md': {
      try { const rec = exportRecord(); downloadText(safeFilename(rec.room.code, 'md'), recordToMarkdown(rec), 'text/markdown;charset=utf-8'); showToast('已生成 Markdown 整盘记录，查看浏览器下载。', 'success'); } catch (e) { showToast(e.message, 'error'); }
      break;
    }
    case 'export-record-json': {
      try { const rec = exportRecord(); downloadText(safeFilename(rec.room.code, 'json'), JSON.stringify(rec, null, 2), 'application/json;charset=utf-8'); showToast('已生成 JSON 整盘记录，查看浏览器下载。', 'success'); } catch (e) { showToast(e.message, 'error'); }
      break;
    }
    case 'copy-record-md': {
      try { const rec = exportRecord(); await navigator.clipboard.writeText(recordToMarkdown(rec)); showToast('整盘记录 Markdown 已复制。', 'success'); } catch (e) { showToast('复制失败：' + e.message, 'error'); }
      break;
    }
    case 'save-magpie': {
      const value = String(document.getElementById('magpie-url-input')?.value || '').trim().replace(/\/+$/, '');
      let valid = false;
      try { const u = new URL(value); valid = ['http:', 'https:'].includes(u.protocol) && Boolean(u.hostname); } catch {}
      if (!valid) { showToast('Magpie 地址要以 http:// 或 https:// 开头，例如 http://127.0.0.1:3425', 'error'); return; }
      A.magpieUrl = value; A.modal = null; savePrefs();
      A.local = { loading: true, online: false, models: [], modelCount: 0, recommended: null };
      render();
      await refreshLocalStatus();
      if (A.local.online) showToast(`已连接 ${A.magpieUrl} · ${A.local.modelCount} 个模型`, 'success');
      else showToast(`连不上 ${A.magpieUrl}，请确认这个地址上的 Magpie 已启动。`, 'error');
      break;
    }
    case 'save-hub': {
      const input = document.getElementById('hub-url-input'); const url = (input?.value || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(url)) { showToast('服务器地址要以 http:// 或 https:// 开头', 'error'); return; }
      A.hubUrl = url; savePrefs(); A.modal = null;
      showToast('联机服务器地址已保存。现在可以创建或加入房间。', 'success'); render(); break;
    }
    case 'open-invite': A.modal = { type: 'invite' }; render(); break;
    case 'copy-invite': {
      try { await navigator.clipboard.writeText(document.getElementById('invite-text')?.value || inviteText(A.view)); showToast('邀请已复制，发给好友即可。', 'success'); }
      catch { showToast('复制失败，请手动选中邀请文字复制。', 'error'); }
      break;
    }
    case 'close-modal': A.modal = null; render(); break;
    case 'modal-backdrop': if (event.target === el) { A.modal = null; render(); } break;
    case 'claim-seat': await doCommand('claimSeat', { seatId: Number(el.dataset.seat) }); break;
    case 'leave-seat': await doCommand('leaveSeat', {}); break;
    case 'open-add-ai': openAIModal(Number(el.dataset.seat), false); break;
    case 'open-edit-ai': openAIModal(Number(el.dataset.seat), true); break;
    case 'remove-ai': if (await doCommand('removeAI', { seatId: Number(el.dataset.seat) })) A.modal = null; break;
    case 'confirm-ai': {
      const m = A.aiDraftModel || document.getElementById('ai-model-select')?.value || '';
      const modelObj = (A.local.models || []).find((x) => x.id === m) || { id: m, display_name: m };
      const ok = await doCommand(A.modal.edit ? 'updateAI' : 'addAI', { seatId: A.modal.seatId, modelId: modelObj.id, modelName: modelObj.display_name || modelObj.id });
      if (ok) A.modal = null;
      render(); break;
    }
    case 'fill-ai': { const m = defaultLocalModel(); if (!m) { showToast('本地 Magpie 没有可用模型。', 'error'); break; } await doCommand('fillAI', { modelId: m.id, modelName: m.display_name }); break; }
    case 'open-all-ai': if (!defaultLocalModel()) showToast('本地 Magpie 没有可用模型。', 'error'); else { A.modal = { type: 'allai' }; render(); } break;
    case 'confirm-all-ai': { const m = defaultLocalModel(); A.modal = null; await doCommand('makeAllAI', { modelId: m.id, modelName: m.display_name }); break; }
    case 'lobby-count-minus': await doCommand('setSeatCount', { count: A.view.room.seatCount - 1 }); break;
    case 'lobby-count-plus': await doCommand('setSeatCount', { count: A.view.room.seatCount + 1 }); break;
    case 'start-game': if (await doCommand('startGame', {})) showToast('入夜了。', 'success'); break;
    case 'role-ack': A.roleRevealOpen = false; render(); break;
    case 'pick-target': {
      const id = Number(el.dataset.id);
      const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId);
      if (task && task.allowedTargets.includes(id)) { A.selected = id; render(); }
      break;
    }
    case 'confirm-target': {
      const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId);
      if (!task) break;
      if (A.selected == null) { showToast('先选一位玩家。'); break; }
      A.submitting = true;
      try { await submitTask(task.id, { target: A.selected }); } catch (error) { showToast(error.message || '行动失败', 'error'); }
      A.submitting = false; break;
    }
    case 'prompt-skip': { const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId); if (task) { try { await submitTask(task.id, { target: null }); } catch (error) { showToast(error.message || '行动失败', 'error'); } } break; }
    case 'speech-submit': {
      const value = String(document.getElementById('speech-input')?.value ?? A.speechDraft ?? '').trim();
      if (!value) { showToast('至少说一句话，或者点“这轮先过”。'); break; }
      const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId);
      if (task) { try { await submitTask(task.id, { speech: [...value].slice(0, 360).join('') }); } catch (error) { showToast(error.message || '发言失败', 'error'); } }
      break;
    }
    case 'speech-pass': { const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId); if (task) { try { await submitTask(task.id, { speech: '这一轮我先过，听听大家怎么说。' }); } catch (error) { showToast(error.message || '发言失败', 'error'); } } break; }
    case 'witch-save': { const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId); if (task) try { await submitTask(task.id, { action: 'save' }); } catch (e) { showToast(e.message, 'error'); } break; }
    case 'witch-none': { const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId); if (task) try { await submitTask(task.id, { action: 'none' }); } catch (e) { showToast(e.message, 'error'); } break; }
    case 'witch-poison-toggle': A.witchPoison = !A.witchPoison; if (!A.witchPoison) A.selected = null; render(); break;
    case 'confirm-poison': { const task = (A.view.tasks || []).find((t) => t.seatId === A.view.you.seatId); if (task && A.selected != null) try { await submitTask(task.id, { action: 'poison', target: A.selected }); } catch (e) { showToast(e.message, 'error'); } break; }
    case 'rematch': await doCommand('rematch', {}); break;
    case 'reopen-lobby': await doCommand('reopenLobby', {}); break;
    case 'leave-room': {
      if (A.session && !A.view?.you?.isHost) { try { await command('leaveRoom', {}); } catch {} }
      clearSession(); showToast('你已离开房间。'); render(); break;
    }
    default: break;
  }
}

appEl.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || !appEl.contains(el)) return;
  handleAction(el.dataset.action, el, event).catch((error) => { console.error(error); showToast(error.message || '操作失败', 'error'); });
});

appEl.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'nickname-input') { A.nickname = target.value; savePrefs(); }
  else if (target.id === 'join-code-input') { A.joinCode = target.value.toUpperCase(); target.value = A.joinCode; }
  else if (target.id === 'speech-input') { A.speechDraft = target.value; const c = document.getElementById('speech-count'); if (c) c.textContent = `${A.speechDraft.length} / 360`; }
});

appEl.addEventListener('change', (event) => {
  if (event.target.id === 'ai-model-select') A.aiDraftModel = event.target.value;
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && A.modal) { A.modal = null; render(); }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target?.id === 'speech-input') document.querySelector('[data-action="speech-submit"]')?.click();
});

async function tryResume() {
  const saved = readJson(LS_SESSION, null);
  if (!saved?.roomCode || !saved?.memberId) return;
  if (saved.hubUrl && saved.hubUrl !== hubBase()) return;
  A.session = saved;
  await pollOnce();
  if (!A.session) return;
  if (A.view) showToast('已接回你上次的房间。');
}

async function init() {
  render();
  await refreshLocalStatus();
  if (A.joinCode) await previewRoom(false);
  await tryResume();
  setInterval(pollOnce, 550);
}

window.__MISTVEIL_MULTI__ = { get state() { return A; } };
void init();
