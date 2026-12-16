/**
 * 雾隐镇 · 九人狼人杀规则引擎
 *
 * 纯规则状态迁移：不读 DOM、不发网络请求，可在 Node 中直接测试。
 * 所有随机性都由 seed 驱动的 mulberry32 产生，便于复盘与回归。
 */

export const ROLE_DEFS = Object.freeze({
  werewolf: {
    id: 'werewolf',
    name: '狼人',
    title: '月下猎手',
    camp: 'wolf',
    campName: '狼人阵营',
    color: '#d46b5c',
    short: '夜晚与同伴猎杀一人，白天用谎言藏身。',
    description: '你睁开眼，看见同伴泛着幽绿的光。每个夜晚，你们共同选择一名镇民带走；每个白天，你要把獠牙藏进笑容里。',
    tips: ['每晚与狼队友共同选择一人袭击', '开局就知道所有狼队友是谁', '屠尽平民、屠尽神职，或狼数不少于好人即获胜'],
  },
  seer: {
    id: 'seer',
    name: '预言家',
    title: '掌灯之人',
    camp: 'good',
    campName: '好人阵营',
    color: '#8db8dc',
    short: '每晚查验一名玩家的阵营：狼人，或好人。',
    description: '你在月光下凝视一双眼睛，便能看见对方的阵营。可你看得越清，也越容易被黑暗盯上。',
    tips: ['每晚可查验一名存活玩家的阵营', '查验结果只属于你，可以如实公布，也可以被狼人冒充', '带领好人放逐全部狼人即获胜'],
  },
  witch: {
    id: 'witch',
    name: '女巫',
    title: '持药之人',
    camp: 'good',
    campName: '好人阵营',
    color: '#b79adb',
    short: '拥有解药与毒药各一瓶，每晚至多使用一瓶。',
    description: '你的药囊里装着两瓶药：一瓶把命从夜里抢回来，一瓶把命送进夜里。药只有这么多，别轻易浪费。',
    tips: ['每晚会得知狼人袭击了谁', '解药可以救回被袭击者（包括自己），毒药可以毒死一名存活玩家', '每晚至多使用一瓶药；解药、毒药各只有一瓶', '被毒死的猎人不能开枪'],
  },
  hunter: {
    id: 'hunter',
    name: '猎人',
    title: '执枪之人',
    camp: 'good',
    campName: '好人阵营',
    color: '#e29a6d',
    short: '被狼人杀害或被放逐时，可以开枪带走一名玩家。',
    description: '你背着镇上唯一一杆猎枪。只要还有最后一口气，你就能拉一个人一起走进雾里。',
    tips: ['被狼人袭击或被投票放逐时，可以开枪带走一名存活玩家，也可放弃', '被女巫毒杀时不能开枪', '被猎人开枪带走的玩家不能发动技能'],
  },
  villager: {
    id: 'villager',
    name: '平民',
    title: '守夜之人',
    camp: 'good',
    campName: '好人阵营',
    color: '#a8b890',
    short: '没有技能，只有一双看人的眼睛和一张选票。',
    description: '你没有什么秘密，只有一双看人的眼睛。听清楚每一句话，投出每一票——狼人最怕的，就是认真的平民。',
    tips: ['没有夜间技能', '白天靠发言、逻辑与投票找出狼人', '所有狼人出局即获胜'],
  },
});

export const ROLE_ORDER = Object.freeze(['werewolf', 'seer', 'witch', 'hunter', 'villager']);
export const ROLE_DECK = Object.freeze([
  'werewolf', 'werewolf', 'werewolf',
  'villager', 'villager', 'villager',
  'seer', 'witch', 'hunter',
]);
export const ROLE_COUNTS = Object.freeze({ werewolf: 3, villager: 3, seer: 1, witch: 1, hunter: 1 });
export const ROLE_OPTIONS = Object.freeze(['random', 'werewolf', 'seer', 'witch', 'hunter', 'villager']);
export const GOD_ROLES = Object.freeze(['seer', 'witch', 'hunter']);

export const SEATS = Object.freeze([
  { id: 1, name: '旅人', title: '外乡来客', persona: '你刚从山外回到雾隐镇。' },
  { id: 2, name: '沈砚', title: '律师', persona: '冷峻缜密，说话像在陈述案卷；习惯先列证据，再下判断。' },
  { id: 3, name: '江晚', title: '诗人', persona: '敏感浪漫，常从语气和细节判断人心，说话带一点比喻。' },
  { id: 4, name: '顾北', title: '记者', persona: '直率犀利，喜欢追问矛盾，发言短促有力。' },
  { id: 5, name: '白露', title: '医生', persona: '温柔克制，逻辑清楚，不喜欢没有依据的指控。' },
  { id: 6, name: '程野', title: '钟表匠', persona: '固执严谨，重时间线与票型，不轻信直觉。' },
  { id: 7, name: '宋辞', title: '茶客', persona: '爱开玩笑，松弛敏锐，用轻松语气点破破绽。' },
  { id: 8, name: '林雾', title: '画师', persona: '安静敏锐，观察细节，讲话有画面感。' },
  { id: 9, name: '唐果', title: '学生', persona: '活泼直白，容易紧张但敢说，常凭直觉带队。' },
]);

/** 可复现的 32 位随机数发生器。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(array, rng) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

export function seatLabel(state, id) {
  const p = getPlayer(state, id);
  return `${id}号 ${p.name}`;
}

export function getPlayer(state, id) {
  const player = state.players.find((p) => p.id === id);
  if (!player) throw new Error(`不存在的玩家编号：${id}`);
  return player;
}

export function alivePlayers(state) {
  return state.players.filter((p) => p.alive);
}

export function aliveIds(state) {
  return alivePlayers(state).map((p) => p.id);
}

export function getCamp(role) {
  return ROLE_DEFS[role].camp;
}

export function findRole(state, role) {
  return state.players.find((p) => p.role === role) ?? null;
}

/**
 * 创建一局九人局。
 * @param {{userRole?: string, seed?: number, model?: string, modelName?: string, mode?: 'magpie'|'demo', now?: number}} options
 */
export function createGame(options = {}) {
  const userRolePref = options.userRole ?? 'random';
  if (!ROLE_OPTIONS.includes(userRolePref)) throw new Error(`无效的底牌偏好：${userRolePref}`);
  const seed = (options.seed ?? Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
  const rng = mulberry32(seed);
  const deck = [...ROLE_DECK];

  let userRole;
  if (userRolePref === 'random') {
    userRole = deck.splice(Math.floor(rng() * deck.length), 1)[0];
  } else {
    const index = deck.indexOf(userRolePref);
    if (index < 0) throw new Error(`牌堆中没有这张底牌：${userRolePref}`);
    deck.splice(index, 1);
    userRole = userRolePref;
  }
  shuffle(deck, rng);
  const roleForSeat = [userRole, ...deck];

  const players = SEATS.map((seat, index) => ({
    ...seat,
    role: roleForSeat[index],
    camp: ROLE_DEFS[roleForSeat[index]].camp,
    alive: true,
    death: null,
    isHuman: index === 0,
  }));

  return {
    version: 1,
    seed,
    round: 1,
    phase: 'roleReveal',
    config: {
      userRole: userRolePref,
      model: options.model ?? '',
      modelName: options.modelName ?? options.model ?? '',
      mode: options.mode === 'demo' ? 'demo' : 'magpie',
    },
    players,
    transcript: [],
    privateLog: [],
    potions: { antidote: true, poison: true },
    seerChecks: [],
    night: null,
    speech: null,
    vote: null,
    pendingHunter: null,
    winner: null,
    aiMemory: {},
    createdAt: options.now ?? Date.now(),
  };
}

export function addPrivateLog(state, kind, text) {
  state.privateLog.push({ round: state.round, kind, text });
}

/** 从身份揭示进入第一夜；也从上一轮投票结束后进入下一夜。 */
export function beginNight(state) {
  if (state.pendingHunter) throw new Error('猎人尚未完成开枪结算');
  if (state.winner) throw new Error('本局已经结束');
  if (state.phase === 'voteResult') {
    state.round += 1;
  } else if (state.phase !== 'roleReveal') {
    throw new Error(`当前阶段不能入夜：${state.phase}`);
  }
  state.phase = 'night';
  state.night = {
    wolfTarget: null,
    wolfProposals: [],
    seerTarget: null,
    seerResult: null,
    witchAction: 'none',
    witchDecided: false,
    poisonTarget: null,
    saved: false,
    deaths: null,
  };
  state.speech = null;
  state.vote = null;
  state.pendingHunter = null;
  return state.night;
}

export function setWolfTarget(state, targetId) {
  if (state.phase !== 'night' || !state.night) throw new Error('现在不是夜晚行动阶段');
  const target = getPlayer(state, targetId);
  if (!target.alive) throw new Error('不能袭击已出局的玩家');
  if (target.role === 'werewolf') throw new Error('狼人不能袭击狼队友');
  state.night.wolfTarget = targetId;
  if (state.players[0].role === 'werewolf' && state.players[0].alive) {
    addPrivateLog(state, 'wolf', `第 ${state.round} 夜，你与狼队决定袭击 ${seatLabel(state, targetId)}。`);
  }
  return targetId;
}

export function recordWolfProposals(state, proposals) {
  if (state.phase !== 'night' || !state.night) throw new Error('现在不是夜晚行动阶段');
  state.night.wolfProposals = proposals.map((p) => ({
    playerId: p.playerId,
    targetId: p.targetId ?? null,
    reason: typeof p.reason === 'string' ? p.reason.slice(0, 200) : '',
  }));
  const counts = new Map();
  for (const p of state.night.wolfProposals) {
    if (p.targetId == null) continue;
    counts.set(p.targetId, (counts.get(p.targetId) ?? 0) + 1);
  }
  let chosen = null;
  if (counts.size) {
    const max = Math.max(...counts.values());
    const tied = [...counts.entries()].filter(([, count]) => count === max).map(([id]) => id);
    chosen = tied[Math.floor(Math.random() * tied.length)];
  }
  if (chosen != null) setWolfTarget(state, chosen);
  return chosen;
}

export function setSeerCheck(state, targetId) {
  if (state.phase !== 'night' || !state.night) throw new Error('现在不是夜晚行动阶段');
  const seer = findRole(state, 'seer');
  if (!seer || !seer.alive) throw new Error('预言家不在场');
  if (targetId === seer.id) throw new Error('预言家不能查验自己');
  const target = getPlayer(state, targetId);
  if (!target.alive) throw new Error('只能查验存活玩家');
  const result = target.role === 'werewolf' ? 'wolf' : 'good';
  state.night.seerTarget = targetId;
  state.night.seerResult = result;
  state.seerChecks.push({ round: state.round, seerId: seer.id, targetId, result });
  if (seer.isHuman) {
    addPrivateLog(state, 'seer', `第 ${state.round} 夜，你查验了 ${seatLabel(state, targetId)}：${result === 'wolf' ? '狼人' : '好人'}。`);
  }
  return result;
}

/**
 * @param {'none'|'save'|'poison'} action
 * @param {number|null} targetId 仅在 action === 'poison' 时使用
 */
export function setWitchAction(state, action, targetId = null) {
  if (state.phase !== 'night' || !state.night) throw new Error('现在不是夜晚行动阶段');
  if (!['none', 'save', 'poison'].includes(action)) throw new Error(`无效的女巫行动：${action}`);
  const witch = findRole(state, 'witch');
  if (!witch || !witch.alive) throw new Error('女巫不在场');
  if (state.night.witchDecided) throw new Error('女巫今晚已经用过药了（每晚至多一次）');

  if (action === 'save') {
    if (!state.potions.antidote) throw new Error('解药已经用完了');
    if (state.night.wolfTarget == null) throw new Error('今夜没有人被狼人袭击');
    state.potions.antidote = false;
    state.night.witchAction = 'save';
    state.night.saved = true;
    state.night.witchDecided = true;
    if (witch.isHuman) addPrivateLog(state, 'witch', `第 ${state.round} 夜，你用解药救下了 ${seatLabel(state, state.night.wolfTarget)}。`);
  } else if (action === 'poison') {
    if (!state.potions.poison) throw new Error('毒药已经用完了');
    const target = getPlayer(state, targetId);
    if (!target.alive) throw new Error('只能毒杀存活玩家');
    if (target.id === witch.id) throw new Error('女巫不能毒死自己');
    state.potions.poison = false;
    state.night.witchAction = 'poison';
    state.night.poisonTarget = targetId;
    state.night.witchDecided = true;
    if (witch.isHuman) addPrivateLog(state, 'witch', `第 ${state.round} 夜，你用毒药毒杀了 ${seatLabel(state, targetId)}。`);
  } else {
    state.night.witchAction = 'none';
    state.night.poisonTarget = null;
    state.night.saved = false;
    state.night.witchDecided = true;
  }
  return state.night;
}

/** 结算狼刀、解药、毒药，公布天明死讯，并标记猎人机会。 */
export function resolveNight(state) {
  if (state.phase !== 'night' || !state.night) throw new Error('现在不是夜晚结算阶段');
  if (state.night.wolfTarget == null) throw new Error('狼人还没有选择袭击目标');
  const night = state.night;
  const deaths = [];
  const wolfDeath = night.witchAction === 'save' ? null : night.wolfTarget;
  const poisonDeath = night.witchAction === 'poison' ? night.poisonTarget : null;

  if (wolfDeath != null && wolfDeath === poisonDeath) {
    deaths.push({ id: wolfDeath, cause: 'poison' });
  } else {
    if (wolfDeath != null) deaths.push({ id: wolfDeath, cause: 'wolf' });
    if (poisonDeath != null) deaths.push({ id: poisonDeath, cause: 'poison' });
  }

  for (const death of deaths) {
    const player = getPlayer(state, death.id);
    player.alive = false;
    player.death = { round: state.round, cause: death.cause };
  }
  night.deaths = deaths;
  state.transcript.push({ round: state.round, kind: 'dawn', deaths: deaths.map((d) => d.id) });
  state.phase = 'dawn';

  const hunter = findRole(state, 'hunter');
  const hunterDeath = deaths.find((d) => d.id === hunter?.id);
  if (hunterDeath && hunterDeath.cause === 'wolf') {
    state.pendingHunter = { hunterId: hunter.id, trigger: 'night' };
    state.winner = null;
  } else {
    state.winner = computeWinner(state);
  }
  return { deaths };
}

/** 白天开始：按种子与轮次轮转出发言顺序。 */
export function startSpeeches(state) {
  if (state.phase !== 'dawn') throw new Error('只有天亮后才能开始发言');
  if (state.pendingHunter) throw new Error('猎人尚未完成开枪结算');
  if (state.winner) throw new Error('本局已经结束');
  const ids = aliveIds(state);
  if (!ids.length) throw new Error('没有存活玩家');
  const offset = (state.round * 2 + state.seed) % ids.length;
  const order = [...ids.slice(offset), ...ids.slice(0, offset)];
  state.speech = { order, index: 0 };
  state.phase = 'speeches';
  state.transcript.push({ round: state.round, kind: 'order', order: [...order] });
  return state.speech;
}

export function currentSpeaker(state) {
  if (state.phase !== 'speeches' || !state.speech) return null;
  return state.speech.order[state.speech.index] ?? null;
}

export function addSpeech(state, speakerId, text) {
  if (state.phase !== 'speeches') throw new Error('现在不是发言阶段');
  const expected = state.speech.order[state.speech.index];
  if (expected !== speakerId) throw new Error(`还没有轮到 ${speakerId} 号发言`);
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('发言不能为空');
  const clipped = [...clean].slice(0, 500).join('');
  state.transcript.push({ round: state.round, kind: 'speech', speakerId, text: clipped });
  state.speech.index += 1;
  if (state.speech.index >= state.speech.order.length) state.phase = 'vote';
  return state.speech.index;
}

/**
 * 计票并放逐最高票者。唯一最高票才放逐；平票或全弃票时无人出局。
 * ballots: [{voterId, targetId|null}]
 */
export function castVotes(state, ballots) {
  if (state.phase !== 'vote') throw new Error('现在不是投票阶段');
  if (!Array.isArray(ballots)) throw new Error('选票格式错误');
  const alive = new Set(aliveIds(state));
  if (ballots.length !== alive.size) throw new Error('每位存活玩家都必须投票');
  const seen = new Set();
  const clean = [];
  for (const ballot of ballots) {
    const voterId = Number(ballot.voterId);
    const targetId = ballot.targetId == null || ballot.targetId === '' ? null : Number(ballot.targetId);
    if (!alive.has(voterId)) throw new Error(`投票人 ${voterId} 不在场`);
    if (seen.has(voterId)) throw new Error(`投票人 ${voterId} 重复投票`);
    seen.add(voterId);
    if (targetId != null) {
      if (!alive.has(targetId)) throw new Error('不能投给已出局玩家');
      if (targetId === voterId) throw new Error('不能投给自己');
    }
    clean.push({ voterId, targetId });
  }
  const tally = {};
  for (const ballot of clean) {
    if (ballot.targetId == null) continue;
    tally[ballot.targetId] = (tally[ballot.targetId] ?? 0) + 1;
  }
  const counts = Object.values(tally);
  const max = counts.length ? Math.max(...counts) : 0;
  const leaders = max > 0 ? Object.keys(tally).filter((id) => tally[id] === max).map(Number) : [];
  const tie = leaders.length > 1;
  const exiledId = leaders.length === 1 ? leaders[0] : null;

  if (exiledId != null) {
    const exiled = getPlayer(state, exiledId);
    exiled.alive = false;
    exiled.death = { round: state.round, cause: 'exile' };
  }

  state.vote = { ballots: clean, tally, exiledId, tie, leaders };
  state.transcript.push({
    round: state.round,
    kind: 'vote',
    ballots: clean.map((b) => ({ ...b })),
    tally: { ...tally },
    exiledId,
    tie,
  });
  state.phase = 'voteResult';

  if (exiledId != null && getPlayer(state, exiledId).role === 'hunter') {
    state.pendingHunter = { hunterId: exiledId, trigger: 'exile' };
    state.winner = null;
  } else {
    state.pendingHunter = null;
    state.winner = computeWinner(state);
  }
  return state.vote;
}

/**
 * 猎人开枪。targetId 为 null 表示放弃。
 * 必须先由 resolveNight 或 castVotes 写入 pendingHunter。
 */
export function shootHunter(state, targetId = null) {
  if (!state.pendingHunter) throw new Error('现在没有可发动的猎人技能');
  const hunterId = state.pendingHunter.hunterId;
  if (targetId != null) {
    const target = getPlayer(state, targetId);
    if (!target.alive) throw new Error('只能带走存活玩家');
    if (targetId === hunterId) throw new Error('猎人不能带走自己');
    target.alive = false;
    target.death = { round: state.round, cause: 'hunter' };
  }
  state.transcript.push({ round: state.round, kind: 'hunter', hunterId, targetId: targetId ?? null });
  if (hunterId === 1) {
    addPrivateLog(
      state,
      'hunter',
      targetId == null
        ? '你放下了猎枪。'
        : `你发动猎人技能，带走了 ${seatLabel(state, targetId)}。`,
    );
  }
  state.pendingHunter = null;
  state.winner = computeWinner(state);
  return state.winner;
}

/**
 * 狼人胜利：屠尽平民 / 屠尽神职 / 狼数不少于好人数（绑票）。
 * 好人胜利：所有狼人出局。
 */
export function computeWinner(state) {
  const alive = alivePlayers(state);
  const wolves = alive.filter((p) => p.role === 'werewolf').length;
  const good = alive.length - wolves;
  const villagers = alive.filter((p) => p.role === 'villager').length;
  const gods = alive.filter((p) => GOD_ROLES.includes(p.role)).length;

  if (wolves === 0) {
    return { side: 'good', reason: '最后一只狼倒在晨雾里，雾隐镇等来了真正的天亮。' };
  }
  if (villagers === 0) {
    return { side: 'wolves', reason: '所有平民都已出局——狼人完成了屠边。' };
  }
  if (gods === 0) {
    return { side: 'wolves', reason: '所有神职都已出局——狼人完成了屠边。' };
  }
  if (wolves >= good) {
    return { side: 'wolves', reason: '狼人的数量已不少于好人，完成了绑票，它们不再需要隐藏。' };
  }
  return null;
}

/** 给 UI 用的简单语义化信息，不会泄露身份。 */
export function publicDawnText(event) {
  if (!event || event.kind !== 'dawn') return '';
  if (!event.deaths || event.deaths.length === 0) return '昨夜是平安夜，无人离场。';
  return `昨夜，${event.deaths.map((id) => `${id}号`).join('、')}倒牌。`;
}

export function roleCountsText() {
  return ROLE_DECK.reduce((acc, role) => {
    acc[role] = (acc[role] ?? 0) + 1;
    return acc;
  }, {});
}
