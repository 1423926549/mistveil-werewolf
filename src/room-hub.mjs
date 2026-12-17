/**
 * 雾隐镇多人桌 · 房间协调中心（服务端权威）
 *
 * 纯 Node、零外部依赖。房间状态只在这里改变；客户端拿到的是一份按席位裁剪的 view：
 * - 所有人：公开时间线、座位状态、阶段、票型
 * - 自己：本人席位 + 自己托管的 AI 的私密信息与待办任务
 * 其他席位永远看不到底牌、夜间动作与查验结果。
 *
 * 异地部署：把这个模块挂进 server.mjs 的 /api/rooms/* 即可（server.mjs 已接入）。
 */

import crypto from 'node:crypto';
import * as E from '../public/js/engine.js';
import { normalizeAIResponse, setAIMemory } from '../public/js/ai.js';
import {
  AI_ROSTER,
  COUNT_MAX,
  COUNT_MIN,
  buildRoleDeck,
  countIsValid,
  personaForSeat,
  roleComposition,
} from '../public/js/multi-config.js';

export class RoomError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode(length = 6) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return out;
}

function cleanNickname(raw) {
  const value = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return ([...value].slice(0, 16).join('')) || '无名旅人';
}

function token() {
  return crypto.randomBytes(18).toString('hex');
}

function seatOwnerId(seat) {
  return seat.kind === 'human' ? seat.memberId : seat.kind === 'ai' ? seat.ownerId : null;
}

function getPlayer(g, seatId) {
  const p = g?.players?.find((x) => x.id === seatId);
  if (!p) throw new RoomError('BAD_SEAT', '找不到这个座位');
  return p;
}

function makeEmptySeat(id) {
  return { id, kind: 'empty', memberId: null, name: null, title: null, persona: null, ownerId: null, modelId: null, modelName: null };
}

function shuffledDeck(seed, count) {
  const deck = buildRoleDeck(count);
  const rng = E.mulberry32(seed);
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function createMultiGame(room, seed = crypto.randomBytes(4).readUInt32LE(0)) {
  const deck = shuffledDeck(seed, room.seats.length);
  const players = room.seats.map((seat, i) => {
    const role = deck[i];
    return {
      id: seat.id,
      name: seat.name,
      title: seat.title,
      persona: seat.persona,
      kind: seat.kind, // human | ai
      ownerId: seatOwnerId(seat),
      modelId: seat.kind === 'ai' ? seat.modelId : '',
      modelName: seat.kind === 'ai' ? seat.modelName : '',
      role,
      camp: E.ROLE_DEFS[role].camp,
      alive: true,
      death: null,
      isHuman: seat.kind === 'human',
    };
  });
  return {
    version: 2,
    seed,
    round: 1,
    phase: 'roleReveal',
    players,
    transcript: [],
    privateLog: [],
    seerChecks: [],
    potions: { antidote: true, poison: true },
    night: null,
    speech: null,
    vote: null,
    pendingHunter: null,
    winner: null,
    aiMemory: {},
    ballotMap: null,
    createdAt: Date.now(),
  };
}

class RoomHub {
  constructor(options = {}) {
    this.rooms = new Map();
    this.now = options.now || (() => Date.now());
    this.dawnMs = options.dawnMs ?? 1300;
    this.voteResultMs = options.voteResultMs ?? 1900;
    // 多人桌平衡规则（v2.3+）：屠城 —— 只有所有好人出局，狼人才获胜；
    // 原「屠边 + 绑票」对好人太苛刻，会让一两次失误就直接狼胜。
    this.winRule = options.winRule || 'city';
  }

  /* ───────────────────────── 基础 ───────────────────────── */

  _room(code) {
    const room = this.rooms.get(String(code || '').toUpperCase());
    if (!room) throw new RoomError('ROOM_NOT_FOUND', '没有找到这个房间，请确认邀请码是否正确', 404);
    return room;
  }

  _member(room, memberId, memberToken) {
    const member = room.members.get(memberId);
    if (!member || member.token !== memberToken) throw new RoomError('AUTH_FAILED', '身份已失效，请重新加入房间', 401);
    member.lastSeen = this.now();
    return member;
  }

  _touch(room) {
    room.revision = (room.revision || 0) + 1;
    room.updatedAt = this.now();
  }

  _feed(room, text) {
    room.feedSeq = (room.feedSeq || 0) + 1;
    room.feed.push({ id: room.feedSeq, at: this.now(), text });
    if (room.feed.length > 60) room.feed.splice(0, room.feed.length - 60);
  }

  _newMember(room, nickname, isHost) {
    let id;
    do id = `m_${crypto.randomBytes(4).toString('hex')}`;
    while (room.members.has(id));
    const member = {
      id,
      nickname: cleanNickname(nickname),
      token: token(),
      isHost: Boolean(isHost),
      seatId: null,
      joinedAt: this.now(),
      lastSeen: this.now(),
    };
    room.members.set(id, member);
    return member;
  }

  _newCode() {
    let code;
    do code = randomCode(6);
    while (this.rooms.has(code));
    return code;
  }

  _claimSeat(room, member, seatId) {
    const seat = room.seats.find((s) => s.id === Number(seatId));
    if (!seat) throw new RoomError('BAD_SEAT', '找不到这个座位');
    if (seat.kind !== 'empty') throw new RoomError('SEAT_TAKEN', '这个座位已经有人了');
    if (member.seatId) this._releaseSeat(room, member);
    seat.kind = 'human';
    seat.memberId = member.id;
    seat.name = member.nickname;
    seat.title = '玩家';
    seat.persona = '';
    member.seatId = seat.id;
    this._feed(room, `${member.nickname} 坐到了 ${seat.id} 号位`);
    this._touch(room);
  }

  _releaseSeat(room, member) {
    if (!member.seatId) return;
    const seat = room.seats.find((s) => s.id === member.seatId);
    if (seat && seat.kind === 'human' && seat.memberId === member.id) {
      room.seats[seat.id - 1] = makeEmptySeat(seat.id);
    }
    member.seatId = null;
  }

  _addAI(room, member, seatId, modelId, modelName, silent = false) {
    const seat = room.seats.find((s) => s.id === Number(seatId));
    if (!seat) throw new RoomError('BAD_SEAT', '找不到这个座位');
    if (seat.kind !== 'empty') throw new RoomError('SEAT_TAKEN', '这个座位不是空位');
    if (!String(modelId || '').trim()) throw new RoomError('MODEL_REQUIRED', '请先为这个 AI 选择模型');
    const persona = personaForSeat(seat.id);
    seat.kind = 'ai';
    seat.memberId = null;
    seat.ownerId = member.id;
    seat.name = persona.name;
    seat.title = persona.title;
    seat.persona = persona.persona;
    seat.modelId = String(modelId).slice(0, 160);
    seat.modelName = String(modelName || modelId).slice(0, 80);
    if (!silent) this._feed(room, `${member.nickname} 在 ${seat.id} 号位补了 AI「${persona.name}」 · ${seat.modelName}`);
    return seat;
  }

  /* ───────────────────────── 房间操作 ───────────────────────── */

  createRoom({ nickname, seatCount = 9 } = {}) {
    const count = Number(seatCount);
    if (!countIsValid(count)) throw new RoomError('BAD_COUNT', `人数必须在 ${COUNT_MIN}–${COUNT_MAX} 之间`);
    const code = this._newCode();
    const room = {
      code,
      createdAt: this.now(),
      updatedAt: this.now(),
      revision: 1,
      status: 'lobby',
      winRule: this.winRule,
      hostMemberId: '',
      seatCount: count,
      seats: Array.from({ length: count }, (_, i) => makeEmptySeat(i + 1)),
      members: new Map(),
      feed: [],
      feedSeq: 0,
      game: null,
      stage: null,
      tasks: new Map(),
      taskSeq: 0,
    };
    const hostMember = this._newMember(room, nickname, true);
    room.hostMemberId = hostMember.id;
    this._feed(room, `${hostMember.nickname} 创建了 ${count} 人房间`);
    // 房主默认入座 1 号位，可随时离席让位给 AI 或观战
    this._claimSeat(room, hostMember, 1);
    this._touch(room);
    this.rooms.set(code, room);
    return this._session(room, hostMember);
  }

  _session(room, member) {
    return { ok: true, roomCode: room.code, memberId: member.id, memberToken: member.token, view: this.view(room, member.id, member.token) };
  }

  preview(code) {
    const room = this.rooms.get(String(code || '').toUpperCase());
    if (!room) return { ok: true, exists: false, roomCode: String(code || '').toUpperCase() };
    const host = room.members.get(room.hostMemberId);
    return {
      ok: true,
      exists: true,
      roomCode: room.code,
      hostName: host?.nickname ?? '—',
      seatCount: room.seatCount,
      filled: room.seats.filter((s) => s.kind !== 'empty').length,
      humans: room.seats.filter((s) => s.kind === 'human').length,
      ai: room.seats.filter((s) => s.kind === 'ai').length,
      status: room.status,
      canJoin: room.status === 'lobby',
    };
  }

  state(code, memberId, memberToken) {
    const room = this._room(code);
    return this.view(room, memberId, memberToken);
  }

  joinRoom(code, nickname) {
    const room = this._room(code);
    if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '这局游戏已经开始，无法再加入');
    const member = this._newMember(room, nickname, false);
    const empty = room.seats.find((s) => s.kind === 'empty');
    if (empty) this._claimSeat(room, member, empty.id);
    else this._feed(room, `${member.nickname} 以观战身份加入`);
    this._feed(room, `${member.nickname} 加入了房间`);
    this._touch(room);
    return this._session(room, member);
  }

  /**
   * 统一 command 入口。type 见下。
   */
  command(code, memberId, memberToken, type, payload = {}) {
    const room = this._room(code);
    const member = this._member(room, memberId, memberToken);
    switch (type) {
      case 'claimSeat':
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能改座位');
        this._claimSeat(room, member, payload.seatId);
        break;
      case 'leaveSeat':
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能离席');
        this._releaseSeat(room, member);
        this._feed(room, `${member.nickname} 离开了座位`);
        this._touch(room);
        break;
      case 'addAI': {
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能补 AI');
        const seat = this._addAI(room, member, payload.seatId, payload.modelId, payload.modelName);
        this._touch(room);
        return this._session(room, member);
      }
      case 'updateAI': {
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能改模型');
        const seat = room.seats.find((s) => s.id === Number(payload.seatId));
        if (!seat || seat.kind !== 'ai') throw new RoomError('BAD_SEAT', '这个座位不是 AI');
        if (seat.ownerId !== member.id && !member.isHost) throw new RoomError('FORBIDDEN', '只有 AI 的提供者或房主可以更换模型');
        if (!String(payload.modelId || '').trim()) throw new RoomError('MODEL_REQUIRED', '请选择一个模型');
        seat.modelId = String(payload.modelId).slice(0, 160);
        seat.modelName = String(payload.modelName || payload.modelId).slice(0, 80);
        this._feed(room, `${member.nickname} 把 ${seat.id}号「${seat.name}」换成了 ${seat.modelName}`);
        this._touch(room);
        break;
      }
      case 'removeAI': {
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能移除 AI');
        const seat = room.seats.find((s) => s.id === Number(payload.seatId));
        if (!seat || seat.kind !== 'ai') throw new RoomError('BAD_SEAT', '这个座位不是 AI');
        if (seat.ownerId !== member.id && !member.isHost) throw new RoomError('FORBIDDEN', '只有 AI 的提供者或房主可以移除它');
        this._feed(room, `${member.nickname} 移走了 ${seat.id}号 AI「${seat.name}」`);
        room.seats[seat.id - 1] = makeEmptySeat(seat.id);
        this._touch(room);
        break;
      }
      case 'fillAI': {
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能补 AI');
        if (!String(payload.modelId || '').trim()) throw new RoomError('MODEL_REQUIRED', '你的本机 Magpie 还没有可用模型');
        const empty = room.seats.filter((s) => s.kind === 'empty');
        if (!empty.length) throw new RoomError('NO_EMPTY', '已经没有空位了');
        for (const seat of empty) this._addAI(room, member, seat.id, payload.modelId, payload.modelName, true);
        this._feed(room, `${member.nickname} 一键把 ${empty.length} 个空位补成了 AI（${payload.modelName || payload.modelId}）`);
        this._touch(room);
        break;
      }
      case 'makeAllAI': {
        if (!member.isHost) throw new RoomError('FORBIDDEN', '只有房主可以把全桌设为 AI');
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能调整座位');
        if (!String(payload.modelId || '').trim()) throw new RoomError('MODEL_REQUIRED', '你的本机 Magpie 还没有可用模型');
        for (const seat of room.seats) {
          if (seat.kind === 'ai') continue; // 保留已有 AI 的各自模型
          if (seat.kind === 'human') {
            const owner = room.members.get(seat.memberId);
            if (owner) owner.seatId = null;
            room.seats[seat.id - 1] = makeEmptySeat(seat.id);
          }
          this._addAI(room, member, seat.id, payload.modelId, payload.modelName, true);
        }
        this._feed(room, `${member.nickname} 把全桌设为 AI 观战局（真人转为观战）`);
        this._touch(room);
        break;
      }
      case 'setSeatCount': {
        if (!member.isHost) throw new RoomError('FORBIDDEN', '只有房主可以调整游戏人数');
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '对局进行中不能调整人数');
        const next = Number(payload.count);
        if (!countIsValid(next)) throw new RoomError('BAD_COUNT', `人数必须在 ${COUNT_MIN}–${COUNT_MAX} 之间`);
        if (next < room.seatCount) {
          for (let i = next; i < room.seatCount; i += 1) {
            if (room.seats[i].kind !== 'empty') throw new RoomError('SEATS_OCCUPIED', `请先移走 ${i + 1} 号位的玩家或 AI，再减少人数`);
          }
          room.seats.length = next;
        }
        while (room.seats.length < next) room.seats.push(makeEmptySeat(room.seats.length + 1));
        room.seatCount = next;
        this._feed(room, `${member.nickname} 把房间人数设为 ${next} 人`);
        this._touch(room);
        break;
      }
      case 'startGame': {
        if (!member.isHost) throw new RoomError('FORBIDDEN', '只有房主可以开局');
        if (room.status !== 'lobby') throw new RoomError('ROOM_LOCKED', '现在不是大厅阶段');
        const emptyCount = room.seats.filter((s) => s.kind === 'empty').length;
        if (emptyCount) throw new RoomError('SEATS_EMPTY', `还有 ${emptyCount} 个空位，请先入座或补 AI`);
        this._startRoomGame(room);
        break;
      }
      case 'action': {
        this._submitAction(room, member, payload.taskId, payload.action || {});
        break;
      }
      case 'rematch': {
        if (!member.isHost) throw new RoomError('FORBIDDEN', '只有房主可以再开一局');
        if (room.status !== 'finished') throw new RoomError('NOT_FINISHED', '当前还没结束');
        this._startRoomGame(room);
        break;
      }
      case 'reopenLobby': {
        if (!member.isHost) throw new RoomError('FORBIDDEN', '只有房主可以回到大厅');
        if (room.status !== 'finished') throw new RoomError('NOT_FINISHED', '当前还没结束');
        room.status = 'lobby';
        room.game = null;
        room.stage = null;
        room.tasks.clear();
        this._feed(room, `${member.nickname} 回到大厅，重新整队`);
        this._touch(room);
        break;
      }
      case 'leaveRoom': {
        if (member.isHost) throw new RoomError('FORBIDDEN', '房主不能退出当前房间（可以新建房间）');
        this._releaseSeat(room, member);
        room.members.delete(member.id);
        this._feed(room, `${member.nickname} 离开了房间`);
        this._touch(room);
        return { ok: true, left: true };
      }
      default:
        throw new RoomError('UNKNOWN_COMMAND', `未知操作：${type}`);
    }
    return this._session(room, member);
  }

  /* ───────────────────────── 游戏流程 ───────────────────────── */

  _startRoomGame(room) {
    room.status = 'playing';
    room.game = createMultiGame(room);
    room.tasks.clear();
    room.stage = null;
    room.startedAt = this.now();
    room.finishedAt = null;
    E.beginNight(room.game);
    this._startWolfTasks(room);
    this._feed(room, `第 1 夜开始 · ${room.seatCount} 人局`);
    this._touch(room);
  }

  _task(room, seatId, kind, extra = {}) {
    room.taskSeq = (room.taskSeq || 0) + 1;
    const task = { id: `t_${room.taskSeq}`, seatId, kind, ...extra };
    room.tasks.set(task.id, task);
    return task;
  }

  _startWolfTasks(room) {
    const g = room.game;
    room.tasks.clear();
    const wolves = E.alivePlayers(g).filter((p) => p.role === 'werewolf');
    const allowedTargets = E.alivePlayers(g).filter((p) => p.role !== 'werewolf').map((p) => p.id);
    room.stage = { kind: 'wolf', round: g.round };
    for (const w of wolves) {
      this._task(room, w.id, 'wolf', {
        allowedTargets,
        teammateIds: wolves.filter((x) => x.id !== w.id).map((x) => x.id),
      });
    }
    this._touch(room);
  }

  _startSeerStage(room) {
    const g = room.game;
    room.tasks.clear();
    const seer = E.alivePlayers(g).find((p) => p.role === 'seer');
    if (!seer) return this._startWitchStage(room);
    room.stage = { kind: 'seer', round: g.round };
    this._task(room, seer.id, 'seer', {
      allowedTargets: E.alivePlayers(g).filter((p) => p.id !== seer.id).map((p) => p.id),
    });
    this._touch(room);
  }

  _startWitchStage(room) {
    const g = room.game;
    room.tasks.clear();
    const witch = E.alivePlayers(g).find((p) => p.role === 'witch');
    if (!witch) return this._resolveNightStage(room);
    room.stage = { kind: 'witch', round: g.round, victimId: g.night.wolfTarget };
    this._task(room, witch.id, 'witch', {
      victimId: g.night.wolfTarget,
      allowedTargets: E.alivePlayers(g).filter((p) => p.id !== witch.id).map((p) => p.id),
    });
    this._touch(room);
  }

  _resolveNightStage(room) {
    const g = room.game;
    E.resolveNight(g);
    this._enforceWinRule(room);
    // 存下这一夜的完整夜行动，供终局后的整盘记录导出（未终局不发给客户端）。
    if (!g.nightRecords) g.nightRecords = [];
    g.nightRecords.push({
      round: g.round,
      wolfProposals: (g.night.wolfProposals || []).map((x) => ({ seatId: x.playerId, targetId: x.targetId, reason: x.reason || '' })),
      wolfTarget: g.night.wolfTarget ?? null,
      seerChecks: (g.seerChecks || []).filter((c) => c.round === g.round).map((c) => ({ seatId: c.seerId, targetId: c.targetId, result: c.result })),
      witchAction: g.night.witchAction || 'none',
      poisonTarget: g.night.poisonTarget ?? null,
      saved: Boolean(g.night.saved),
      deaths: (g.night.deaths || []).map((d) => ({ seatId: d.id, cause: d.cause })),
    });
    room.tasks.clear();
    const lastDawn = [...g.transcript].reverse().find((e) => e.kind === 'dawn' && e.round === g.round);
    room.stage = { kind: 'dawn', round: g.round, deaths: lastDawn?.deaths ?? [], endsAt: this.now() + this.dawnMs };
    this._touch(room);
  }

  _startHunterStage(room) {
    const g = room.game;
    const ph = g.pendingHunter;
    if (!ph) throw new RoomError('NO_HUNTER', '没有待结算的猎人技能');
    room.tasks.clear();
    room.stage = { kind: 'hunter', round: g.round, hunterId: ph.hunterId, trigger: ph.trigger };
    this._task(room, ph.hunterId, 'hunter', {
      trigger: ph.trigger,
      allowedTargets: E.aliveIds(g).filter((id) => id !== ph.hunterId),
    });
    this._touch(room);
  }

  _startSpeechStage(room) {
    const g = room.game;
    E.startSpeeches(g);
    room.tasks.clear();
    if (g.phase === 'vote') return this._startVoteStage(room);
    const speakerId = E.currentSpeaker(g);
    room.stage = { kind: 'speech', round: g.round, currentSpeakerId: speakerId };
    this._task(room, speakerId, 'speech', {});
    this._touch(room);
  }

  _startVoteStage(room) {
    const g = room.game;
    room.tasks.clear();
    g.ballotMap = {};
    room.stage = { kind: 'vote', round: g.round };
    for (const p of E.alivePlayers(g)) {
      this._task(room, p.id, 'vote', { allowedTargets: E.alivePlayers(g).filter((x) => x.id !== p.id).map((x) => x.id) });
    }
    this._touch(room);
  }

  _startVoteResult(room) {
    const g = room.game;
    room.tasks.clear();
    room.stage = {
      kind: 'voteResult',
      round: g.round,
      exiledId: g.vote?.exiledId ?? null,
      tie: Boolean(g.vote?.tie),
      endsAt: this.now() + this.voteResultMs,
    };
    this._touch(room);
  }

  _startNextNight(room) {
    const g = room.game;
    E.beginNight(g); // phase voteResult → round + 1, fresh night
    this._startWolfTasks(room);
  }

  _finishRoom(room) {
    const g = room.game;
    room.status = 'finished';
    room.stage = { kind: 'gameover' };
    room.tasks.clear();
    room.finishedAt = this.now();
    this._feed(room, `${g.winner?.side === 'good' ? '好人阵营' : '狼人阵营'}获胜 · ${g.winner?.reason || ''}`);
    this._touch(room);
  }

  /** v2.3 默认「屠城」：E.computeWinner 的屠边/绑票结果只在所有好人出局时才生效。 */
  _enforceWinRule(room) {
    const g = room.game;
    if (!g?.winner) return;
    if (room.winRule === 'classic') return;
    if (room.winRule === 'no-bind') {
      if (g.winner.side === 'wolves' && /绑票/.test(g.winner.reason || '')) g.winner = null;
      return;
    }
    if (room.winRule === 'city' && g.winner.side === 'wolves') {
      if (E.alivePlayers(g).some((p) => p.camp === 'good')) {
        g.winner = null;
      } else {
        g.winner = { side: 'wolves', reason: '所有好人都已出局——狼人完成了屠城。' };
      }
    }
  }

  /** 时间驱动的阶段推进：dawn / voteResult 播完自动衔接下一步。 */
  tick(room) {
    const s = room.stage;
    if (!s || !s.endsAt || this.now() < s.endsAt || room.status !== 'playing') return;
    const g = room.game;
    if (s.kind === 'dawn') {
      if (g.pendingHunter) this._startHunterStage(room);
      else if (g.winner) this._finishRoom(room);
      else this._startSpeechStage(room);
    } else if (s.kind === 'voteResult') {
      if (g.pendingHunter) this._startHunterStage(room);
      else if (g.winner) this._finishRoom(room);
      else this._startNextNight(room);
    }
  }

  _submitAction(room, member, taskId, action) {
    if (room.status !== 'playing') throw new RoomError('NOT_PLAYING', '对局还没有开始或已经结束');
    const task = room.tasks.get(taskId);
    if (!task) throw new RoomError('TASK_NOT_FOUND', '这个行动已经失效，请等新的提示');
    const g = room.game;
    const seat = getPlayer(g, task.seatId);
    if (seat.ownerId !== member.id) throw new RoomError('FORBIDDEN', '这不是你的座位或你托管的 AI');

    if (task.kind === 'speech') {
      const norm = normalizeAIResponse('speech', g, task.seatId, action);
      if (!norm) throw new RoomError('BAD_ACTION', '发言不能为空，且不能超过限制');
      if (norm.memory) setAIMemory(g, task.seatId, norm.memory);
      E.addSpeech(g, task.seatId, norm.speech);
      room.tasks.delete(taskId);
      if (g.phase === 'vote') this._startVoteStage(room);
      else {
        const next = E.currentSpeaker(g);
        room.stage = { kind: 'speech', round: g.round, currentSpeakerId: next };
        this._task(room, next, 'speech', {});
        this._touch(room);
      }
      return;
    }

    if (task.kind === 'wolf') {
      const norm = normalizeAIResponse('wolf', g, task.seatId, action);
      if (!norm) throw new RoomError('BAD_ACTION', '狼人必须选择一名存活且不是狼人的玩家');
      if (norm.memory) setAIMemory(g, task.seatId, norm.memory);
      g.night.wolfProposals.push({ playerId: task.seatId, targetId: norm.target, reason: norm.reason || '' });
      room.tasks.delete(taskId);
      if (room.tasks.size === 0) {
        E.recordWolfProposals(g, g.night.wolfProposals);
        this._startSeerStage(room);
      } else this._touch(room);
      return;
    }

    if (task.kind === 'seer') {
      const norm = normalizeAIResponse('seer', g, task.seatId, action);
      if (!norm) throw new RoomError('BAD_ACTION', '请选择一名存活且不是自己的玩家查验');
      if (norm.memory) setAIMemory(g, task.seatId, norm.memory);
      E.setSeerCheck(g, norm.target);
      room.tasks.delete(taskId);
      this._startWitchStage(room);
      return;
    }

    if (task.kind === 'witch') {
      const norm = normalizeAIResponse('witch', g, task.seatId, action);
      if (!norm) throw new RoomError('BAD_ACTION', '女巫行动不合法：请检查药水与目标');
      if (norm.memory) setAIMemory(g, task.seatId, norm.memory);
      E.setWitchAction(g, norm.action, norm.target ?? null);
      room.tasks.delete(taskId);
      this._resolveNightStage(room);
      return;
    }

    if (task.kind === 'vote') {
      const norm = normalizeAIResponse('vote', g, task.seatId, action);
      if (!norm) throw new RoomError('BAD_ACTION', '请投给一名存活且不是自己的玩家，或弃票');
      if (norm.memory) setAIMemory(g, task.seatId, norm.memory);
      g.ballotMap[task.seatId] = norm.target ?? null;
      room.tasks.delete(taskId);
      if (room.tasks.size === 0) {
        const ballots = E.aliveIds(g).map((id) => ({ voterId: id, targetId: g.ballotMap[id] ?? null }));
        E.castVotes(g, ballots);
        this._enforceWinRule(room);
        this._startVoteResult(room);
      } else this._touch(room);
      return;
    }

    if (task.kind === 'hunter') {
      const norm = normalizeAIResponse('hunter', g, task.seatId, action);
      if (!norm) throw new RoomError('BAD_ACTION', '猎人只能带走一名存活玩家，或放弃');
      if (norm.memory) setAIMemory(g, task.seatId, norm.memory);
      const trigger = task.trigger;
      E.shootHunter(g, norm.target ?? null);
      this._enforceWinRule(room);
      room.tasks.delete(taskId);
      if (g.winner) this._finishRoom(room);
      else if (trigger === 'night') this._startSpeechStage(room);
      else this._startNextNight(room);
      return;
    }

    throw new RoomError('UNKNOWN_TASK', '未知的行动类型');
  }

  /* ───────────────────────── 视图裁剪 ───────────────────────── */

  _lobbySeats(room, member) {
    return room.seats.map((s) => {
      const isAI = s.kind === 'ai';
      return {
        id: s.id,
        kind: s.kind,
        name: s.name,
        title: s.title,
        ownerId: isAI ? s.ownerId : s.memberId,
        ownerName: isAI ? room.members.get(s.ownerId)?.nickname ?? '已离开' : s.kind === 'human' ? s.name : null,
        modelId: isAI ? s.modelId : null,
        modelName: isAI ? s.modelName : null,
        isYou: s.kind === 'human' && s.memberId === member.id,
        isOwnedAI: isAI && s.ownerId === member.id,
        alive: true,
        deathRound: null,
        role: null,
        canEditAI: isAI && (s.ownerId === member.id || member.isHost),
      };
    });
  }

  _gameSeats(room, member) {
    const g = room.game;
    const finished = room.status === 'finished';
    return g.players.map((p) => ({
      id: p.id,
      kind: p.kind,
      name: p.name,
      title: p.title,
      persona: p.persona,
      ownerId: p.ownerId,
      ownerName: room.members.get(p.ownerId)?.nickname ?? '已离开',
      modelId: p.kind === 'ai' ? p.modelId : null,
      modelName: p.kind === 'ai' ? p.modelName : null,
      isYou: p.kind === 'human' && p.ownerId === member.id,
      isOwnedAI: p.kind === 'ai' && p.ownerId === member.id,
      alive: p.alive,
      deathRound: p.death?.round ?? null,
      deathCause: p.death?.cause ?? null,
      role: finished || (p.kind === 'human' && p.ownerId === member.id) ? p.role : null,
    }));
  }

  _privateSeats(room, member) {
    const g = room.game;
    if (!g) return [];
    return g.players
      .filter((p) => p.ownerId === member.id)
      .map((p) => ({
        seatId: p.id,
        name: p.name,
        kind: p.kind,
        role: p.role,
        camp: p.camp,
        alive: p.alive,
        memory: g.aiMemory[p.id]?.text || '',
        teammateIds: p.role === 'werewolf' ? g.players.filter((x) => x.role === 'werewolf' && x.id !== p.id).map((x) => x.id) : [],
        seerChecks: p.role === 'seer' ? g.seerChecks.filter((c) => c.seerId === p.id) : [],
        potions: p.role === 'witch' ? { ...g.potions } : null,
      }));
  }

  _tasksFor(room, member) {
    const g = room.game;
    if (!g) return [];
    const out = [];
    for (const t of room.tasks.values()) {
      const p = g.players.find((x) => x.id === t.seatId);
      if (p?.ownerId === member.id) out.push({ ...t });
    }
    return out;
  }

  buildView(room, memberId) {
    const member = room.members.get(memberId);
    const base = {
      ok: true,
      roomCode: room.code,
      revision: room.revision,
      serverNow: this.now(),
      status: room.status,
      you: {
        memberId: member.id,
        nickname: member.nickname,
        isHost: member.isHost,
        seatId: member.seatId,
      },
      room: {
        code: room.code,
        status: room.status,
        seatCount: room.seatCount,
        hostName: room.members.get(room.hostMemberId)?.nickname ?? '—',
        createdAt: room.createdAt,
        startedAt: room.startedAt || null,
        finishedAt: room.finishedAt || null,
        winRule: room.winRule || 'city',
      },
      members: [...room.members.values()].map((m) => ({
        id: m.id, nickname: m.nickname, isHost: m.isHost, seatId: m.seatId,
        online: this.now() - m.lastSeen < 25000,
      })),
      feed: room.feed.slice(-40),
    };

    if (room.status === 'lobby' || !room.game) {
      return {
        ...base,
        seats: this._lobbySeats(room, member),
        stage: null,
        round: 1,
        transcript: [],
        speech: null,
        vote: null,
        winner: null,
        privateSeats: [],
        tasks: [],
      };
    }

    const g = room.game;
    const finished = room.status === 'finished';
    return {
      ...base,
      seats: this._gameSeats(room, member),
      stage: room.stage ? { ...room.stage } : null,
      round: g.round,
      transcript: g.transcript,
      speech: g.speech,
      vote: g.vote,
      winner: g.winner,
      privateSeats: this._privateSeats(room, member),
      tasks: this._tasksFor(room, member),
      memories: finished
        ? Object.entries(g.aiMemory).map(([seatId, value]) => ({ seatId: Number(seatId), text: typeof value === 'string' ? value : value.text })).filter((x) => x.text)
        : [],
      roleSummary: finished ? roleComposition(g.players.length) : null,
      ...(finished ? { nightRecords: g.nightRecords || [] } : {}),
    };
  }

  view(room, memberId, memberToken) {
    const member = this._member(room, memberId, memberToken);
    this.tick(room);
    return this.buildView(room, member.id);
  }
}

export { RoomHub, cleanNickname };
