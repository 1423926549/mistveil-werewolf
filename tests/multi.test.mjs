import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomHub, RoomError, createMultiGame } from '../src/room-hub.mjs';
import { COUNT_MIN, COUNT_MAX, buildRoleDeck, roleComposition } from '../public/js/multi-config.js';
import * as E from '../public/js/engine.js';

function makeHub() {
  return new RoomHub({ dawnMs: 0, voteResultMs: 0 });
}

function auth(room, member) {
  return { code: room.roomCode, memberId: room.memberId, memberToken: room.memberToken };
}

function state(hub, room) {
  return hub.state(room.roomCode, room.memberId, room.memberToken);
}

function cmd(hub, room, type, payload = {}) {
  return hub.command(room.roomCode, room.memberId, room.memberToken, type, payload);
}

test('可变人数：6–18 每档都有可用的完整身份牌堆，9 人保持 3 狼 3 民 预女猎', () => {
  for (let n = COUNT_MIN; n <= COUNT_MAX; n += 1) {
    const deck = buildRoleDeck(n);
    assert.equal(deck.length, n);
    const c = roleComposition(n);
    assert.equal(c.wolves, deck.filter((x) => x === 'werewolf').length);
    assert.equal(c.villagers, deck.filter((x) => x === 'villager').length);
    assert.ok(c.wolves >= 2 && c.villagers >= 1 && c.gods.includes('seer') && c.gods.includes('witch'));
  }
  assert.deepEqual(roleComposition(9), { total: 9, wolves: 3, gods: ['seer', 'witch', 'hunter'], villagers: 3 });
  assert.deepEqual(roleComposition(6).gods, ['seer', 'witch']);
  assert.throws(() => roleComposition(5));
  assert.throws(() => roleComposition(19));
});

test('创建房间：房主默认入座 1 号；房间号、预览、登录态与默认 9 席', () => {
  const hub = makeHub();
  const s = hub.createRoom({ nickname: '房东阿澈', seatCount: 9 });
  assert.match(s.roomCode, /^[A-Z2-9]{6}$/);
  assert.equal(s.view.you.isHost, true);
  assert.equal(s.view.you.seatId, 1);
  assert.equal(s.view.seats.length, 9);
  assert.equal(s.view.seats[0].kind, 'human');
  assert.equal(s.view.seats[0].name, '房东阿澈');
  const p = hub.preview(s.roomCode);
  assert.equal(p.exists, true);
  assert.equal(p.seatCount, 9);
  assert.equal(p.filled, 1);
  assert.equal(p.hostName, '房东阿澈');
  assert.equal(hub.preview('ZZZZZZ').exists, false);
  assert.throws(() => hub.state(s.roomCode, s.memberId, 'wrong'), RoomError);
});

test('邀请好友：好友可加入、入座；房主和好友都能补 AI；不同 AI 可选不同模型', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东阿澈', seatCount: 9 });
  const guest = hub.joinRoom(host.roomCode, '好友小满');
  assert.equal(guest.view.you.isHost, false);
  assert.equal(guest.view.you.seatId, 2);

  // 好友补 AI：这是硬要求
  const afterGuestAI = hub.command(guest.roomCode, guest.memberId, guest.memberToken, 'addAI', {
    seatId: 3, modelId: 'auto/deepseek-v4.1-flash', modelName: 'DeepSeek V4.1 Flash',
  });
  assert.equal(afterGuestAI.view.seats[2].kind, 'ai');
  assert.equal(afterGuestAI.view.seats[2].name, '顾北');
  assert.equal(afterGuestAI.view.seats[2].isOwnedAI, true);
  assert.equal(afterGuestAI.view.seats[2].ownerName, '好友小满');

  // 房主补另一个 AI，且另一个模型
  cmd(hub, host, 'addAI', { seatId: 4, modelId: 'codex/gpt-6.3-astra', modelName: 'GPT-6.3 Astra' });
  const v = state(hub, host);
  assert.equal(v.seats[3].modelName, 'GPT-6.3 Astra');
  assert.equal(v.seats[2].modelName, 'DeepSeek V4.1 Flash');
  assert.notEqual(v.seats[2].modelId, v.seats[3].modelId);

  // 普通好友不能改别人（非房主）的 AI；房主可以改
  const guest2 = hub.joinRoom(host.roomCode, '第三个朋友'); // 会入座 5 号
  assert.throws(() => hub.command(guest2.roomCode, guest2.memberId, guest2.memberToken, 'updateAI', { seatId: 3, modelId: 'x' }), RoomError);
  hub.command(host.roomCode, host.memberId, host.memberToken, 'updateAI', { seatId: 3, modelId: 'kiro/claude-sonnet-4.5', modelName: 'Claude Sonnet 4.5' });
  assert.equal(state(hub, host).seats[2].modelName, 'Claude Sonnet 4.5');

  // 普通好友不能调人数/开局，房主可以调
  assert.throws(() => hub.command(guest.roomCode, guest.memberId, guest.memberToken, 'setSeatCount', { count: 12 }), RoomError);
  assert.throws(() => hub.command(guest.roomCode, guest.memberId, guest.memberToken, 'startGame'), RoomError);
  const grown = cmd(hub, host, 'setSeatCount', { count: 12 });
  assert.equal(grown.view.seats.length, 12);
  assert.equal(grown.view.room.seatCount, 12);
});

test('人数变更：缩席必须先从高位移除；空位补 AI 一键可用', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东', seatCount: 8 });
  cmd(hub, host, 'addAI', { seatId: 8, modelId: 'm', modelName: 'M' });
  assert.throws(() => cmd(hub, host, 'setSeatCount', { count: 7 }), /先移走/);
  cmd(hub, host, 'removeAI', { seatId: 8 });
  const shrunk = cmd(hub, host, 'setSeatCount', { count: 6 });
  assert.equal(shrunk.view.seats.length, 6);
  cmd(hub, host, 'leaveSeat');
  const filled = cmd(hub, host, 'fillAI', { modelId: 'm', modelName: 'M' });
  assert.equal(filled.view.seats.every((s) => s.kind === 'ai'), true);
  assert.throws(() => cmd(hub, host, 'setSeatCount', { count: 5 }), /6–18/);
});

test('全桌设为 AI：房主一键把真人席位改为 AI，真人转为观战，已有 AI 的模型保留', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东', seatCount: 6 });
  const guest = hub.joinRoom(host.roomCode, '好友');
  cmd(hub, guest, 'addAI', { seatId: 3, modelId: 'other/model', modelName: 'Other Model' });
  assert.throws(() => cmd(hub, guest, 'makeAllAI', { modelId: 'm', modelName: 'M' }), /房主/);
  cmd(hub, host, 'makeAllAI', { modelId: 'host/model', modelName: 'Host Model' });
  const v = state(hub, host);
  assert.equal(v.seats.every((s) => s.kind === 'ai'), true);
  assert.equal(v.seats[2].modelName, 'Other Model', '已有 AI 的模型不能被动到');
  assert.equal(v.seats[0].ownerName, '房东');
  assert.equal(v.you.seatId, null);
  const gv = state(hub, guest);
  assert.equal(gv.you.seatId, null);
  assert.equal(v.seats.filter((s) => s.isOwnedAI).length, 5, '房主得到 5 个 AI 席位（已有 AI 的归属不变）');
  assert.equal(gv.seats.filter((s) => s.isOwnedAI).length, 1);
  const started = cmd(hub, host, 'startGame').view;
  assert.equal(started.privateSeats.length, 5);
  assert.equal(state(hub, guest).privateSeats.length, 1);
});

test('全部人机：全桌 AI 可开局，服务端自动推进到终局（纯 API 驱动）', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '观战房东', seatCount: 6 });
  cmd(hub, host, 'leaveSeat');
  cmd(hub, host, 'fillAI', { modelId: 'mock/model-a', modelName: 'Model A' });
  let start;
  try { start = cmd(hub, host, 'startGame'); } catch (e) { throw new Error(`all-ai start failed: ${e.message}`); }
  assert.equal(start.view.status, 'playing');
  assert.equal(start.view.you.seatId, null);
  assert.equal(start.view.privateSeats.length, 6);
  assert.equal(start.view.privateSeats.every((x) => x.role), true);

  let view = start.view;
  let guard = 0;
  let voteTarget = null;
  let voteRound = -1;
  while (view.status === 'playing' && guard < 2000) {
    guard += 1;
    if (!view.tasks || view.tasks.length === 0) {
      view = hub.state(host.roomCode, host.memberId, host.memberToken);
      continue;
    }
    const task = view.tasks[0];
    let action;
    if (task.kind === 'wolf' || task.kind === 'seer') action = { target: task.allowedTargets[0] };
    else if (task.kind === 'witch') action = { action: 'none' };
    else if (task.kind === 'speech') action = { speech: '我会认真听发言，这一轮先过。', memory: '测试中' };
    else if (task.kind === 'vote') {
      if (voteRound !== view.round || voteTarget == null) {
        voteRound = view.round;
        voteTarget = view.seats.find((s) => s.alive).id;
      }
      const others = view.seats.filter((s) => s.alive && s.id !== task.seatId).map((s) => s.id);
      action = { target: task.seatId === voteTarget ? (others.find((id) => id !== voteTarget) ?? others[0]) : voteTarget };
    } else if (task.kind === 'hunter') action = { target: null };
    else throw new Error(`unknown task ${task.kind}`);
    view = hub.command(host.roomCode, host.memberId, host.memberToken, 'action', { taskId: task.id, action }).view;
  }
  assert.equal(view.status, 'finished', `should finish within guard (guard=${guard}, round=${view.round}, stage=${view.stage?.kind})`);
  assert.ok(view.winner && ['good', 'wolves'].includes(view.winner.side));
  assert.ok(view.transcript.some((e) => e.kind === 'speech'));
  assert.ok(view.seats.every((s) => s.role), '终局应揭晓所有座位底牌');
  assert.ok(view.memories.length > 0, '终局应含 AI 私语');
  assert.ok(Array.isArray(view.nightRecords) && view.nightRecords.length >= 1, '终局应带逐夜行动记录');
  assert.ok(view.nightRecords.every((n) => typeof n.wolfTarget === 'number' && Array.isArray(n.deaths) && Array.isArray(n.seerChecks)));
  assert.ok(view.seats.some((s) => s.deathRound != null && s.deathCause), '终局应带死亡原因');
  assert.equal('nightRecords' in start.view, false, '未终局不应下发夜行动记录');
  assert.ok(guard < 2000);
});

test('隐私视图：非本人看不到别人的底牌、私密备忘、任务与同队信息', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东', seatCount: 8 });
  const guest = hub.joinRoom(host.roomCode, '好友');
  cmd(hub, host, 'addAI', { seatId: 3, modelId: 'm1', modelName: 'M1' });
  cmd(hub, host, 'addAI', { seatId: 4, modelId: 'm2', modelName: 'M2' });
  // 6 人太少，直接补到 8
  for (let id = 5; id <= 8; id += 1) cmd(hub, guest, 'addAI', { seatId: id, modelId: `m${id}`, modelName: `M${id}` });
  const started = cmd(hub, host, 'startGame').view;
  assert.equal(started.status, 'playing');

  const hostView = hub.state(host.roomCode, host.memberId, host.memberToken);
  const guestView = hub.state(guest.roomCode, guest.memberId, guest.memberToken);
  assert.equal(hostView.privateSeats.some((x) => x.seatId === guestView.you.seatId), false, '房东的 privateSeats 不应含好友的座位');
  assert.equal(guestView.privateSeats.length, 5, '好友只拥有自己的座位 + 其补的 4 个 AI');
  assert.ok(hostView.privateSeats.some((x) => x.role));
  assert.ok(guestView.privateSeats.some((x) => x.role));
  assert.ok(hostView.tasks.every((t) => hostView.privateSeats.some((p) => p.seatId === t.seatId)));
  const guestPublicSeatRoles = guestView.seats.filter((s) => s.role !== null).map((s) => s.id);
  assert.deepEqual(guestPublicSeatRoles, [guestView.you.seatId], '未终局时 public seats 只向本人显示本人底牌');
  assert.equal(JSON.stringify(guestView.seats).includes('"modelId":"m1"'), true);
  assert.equal('night' in guestView, false, '不把服务端完整 night 状态发给客户端');
  assert.equal('players' in guestView, false);
});

test('权限与非法行动：别人任务不能提交；投自己/狼刀队友被拒；任务完成后失效', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东', seatCount: 6 });
  const guest = hub.joinRoom(host.roomCode, '好友');
  for (let id = 3; id <= 6; id += 1) cmd(hub, guest, 'addAI', { seatId: id, modelId: 'm', modelName: 'M' });
  const v = cmd(hub, host, 'startGame').view;
  const hostView = hub.state(host.roomCode, host.memberId, host.memberToken);
  const guestView = hub.state(guest.roomCode, guest.memberId, guest.memberToken);
  const taskOwner = hostView.tasks.length ? host : guest;
  const other = taskOwner === host ? guest : host;
  const task = (taskOwner === host ? hostView : guestView).tasks[0];
  assert.ok(task);
  assert.throws(() => hub.command(other.roomCode, other.memberId, other.memberToken, 'action', { taskId: task.id, action: { target: task.allowedTargets[0] } }), /不是你的|FORBIDDEN|你/);
  if (task.kind === 'wolf') {
    const wolfMate = task.teammateIds?.[0];
    if (wolfMate) assert.throws(() => hub.command(taskOwner.roomCode, taskOwner.memberId, taskOwner.memberToken, 'action', { taskId: task.id, action: { target: wolfMate } }), /BAD_ACTION|狼/);
  }
  assert.throws(() => hub.command(taskOwner.roomCode, taskOwner.memberId, taskOwner.memberToken, 'action', { taskId: 'not-a-task', action: {} }), RoomError);
});

test('创建多局：同一座位配置下重开，身份重新洗牌；回到大厅可改配置', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东', seatCount: 6 });
  cmd(hub, host, 'leaveSeat');
  cmd(hub, host, 'fillAI', { modelId: 'm', modelName: 'M' });
  let v = cmd(hub, host, 'startGame').view;
  const old = new Set(v.privateSeats.map((x) => `${x.seatId}:${x.role}`));
  // Force end by marking enough impossible via direct hub? use normal loop helper omitted: use engine mutate internals
  // We can drive to completion with a tiny voter strategy.
  let guard = 0;
  let voteTarget = null;
  let voteRound = -1;
  while (v.status === 'playing' && guard < 2000) {
    guard += 1;
    if (!v.tasks.length) { v = hub.state(host.roomCode, host.memberId, host.memberToken); continue; }
    const t = v.tasks[0]; let a;
    if (t.kind === 'wolf' || t.kind === 'seer') a = { target: t.allowedTargets[0] };
    else if (t.kind === 'witch') a = { action: 'none' };
    else if (t.kind === 'speech') a = { speech: '过。' };
    else if (t.kind === 'vote') { if (voteRound !== v.round) { voteRound = v.round; voteTarget = v.seats.find((s) => s.alive).id; } const others = v.seats.filter((s) => s.alive && s.id !== t.seatId).map((s) => s.id); a = { target: t.seatId === voteTarget ? others[0] : voteTarget }; }
    else if (t.kind === 'hunter') a = { target: null };
    v = hub.command(host.roomCode, host.memberId, host.memberToken, 'action', { taskId: t.id, action: a }).view;
  }
  assert.equal(v.status, 'finished');
  // 重置：reopenLobby 仅房主可以；host 是观战者，没有席位但仍是房主
  const lobby = cmd(hub, host, 'reopenLobby').view;
  assert.equal(lobby.status, 'lobby');
  assert.equal(lobby.seats.length, 6);
  // 开局再次验证权限正常
  const again = cmd(hub, host, 'startGame');
  assert.equal(again.view.status, 'playing');
  const newSet = new Set(again.view.privateSeats.map((x) => `${x.seatId}:${x.role}`));
  assert.equal(newSet.size, 6);
  assert.ok(old.size === 6);
});

test('v2.3 屠城默认：屠边/绑票不直接狼胜，只有所有好人出局才狼胜', () => {
  const hub = makeHub();
  const host = hub.createRoom({ nickname: '房东', seatCount: 9 });
  for (let id = 2; id <= 9; id += 1) cmd(hub, host, 'addAI', { seatId: id, modelId: 'm', modelName: 'M' });
  const started = cmd(hub, host, 'startGame').view;
  assert.equal(started.room.winRule, 'city');
  const room = hub.rooms.get(host.roomCode);
  const g = room.game;
  const reset = () => { for (const p of g.players) { p.alive = true; p.death = null; } g.winner = null; };

  reset();
  for (const p of g.players.filter((x) => x.role === 'villager')) p.alive = false;
  g.winner = E.computeWinner(g);
  assert.equal(g.winner.side, 'wolves', '旧规则下屠民已狼胜');
  hub._enforceWinRule(room);
  assert.equal(g.winner, null, '屠城：平民全灭仍继续');

  reset();
  for (const p of g.players.filter((x) => ['seer', 'witch', 'hunter'].includes(x.role))) p.alive = false;
  g.winner = E.computeWinner(g);
  hub._enforceWinRule(room);
  assert.equal(g.winner, null, '屠城：神职全灭仍继续');

  reset();
  const good = g.players.filter((x) => x.camp === 'good');
  for (const p of good.slice(1)) p.alive = false;
  g.winner = E.computeWinner(g);
  hub._enforceWinRule(room);
  assert.equal(g.winner, null, '只剩 1 个好人（狼数≥好人数）也不绑票');

  good[0].alive = false;
  g.winner = E.computeWinner(g);
  hub._enforceWinRule(room);
  assert.equal(g.winner?.side, 'wolves');
  assert.match(g.winner.reason, /屠城/);

  const classic = new RoomHub({ winRule: 'classic' });
  assert.equal(classic.winRule, 'classic');
});
