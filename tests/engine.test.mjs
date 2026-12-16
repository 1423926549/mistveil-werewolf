import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/engine.js';

function make(userRole = 'villager', seed = 7) {
  return E.createGame({ userRole, seed });
}

function aliveNonWolves(g) {
  return E.alivePlayers(g).filter((p) => p.role !== 'werewolf').map((p) => p.id);
}

function toNight(g) {
  E.beginNight(g);
  return g;
}

function toSpeeches(g) {
  E.beginNight(g);
  E.setWolfTarget(g, aliveNonWolves(g)[0]);
  E.setSeerCheck(g, E.alivePlayers(g).find((p) => p.role === 'seer').id === 1 ? 2 : 1);
  E.resolveNight(g);
  if (g.pendingHunter) E.shootHunter(g, null);
  if (!g.winner) E.startSpeeches(g);
  return g;
}

function finishSpeeches(g) {
  while (g.phase === 'speeches') {
    E.addSpeech(g, E.currentSpeaker(g), '我是好人，先听听大家怎么说。');
  }
  return g;
}

test('牌堆：九人局为 3 狼、3 民、预言家、女巫、猎人', () => {
  for (let seed = 1; seed <= 80; seed += 1) {
    const g = make('random', seed);
    const counts = {};
    for (const p of g.players) counts[p.role] = (counts[p.role] ?? 0) + 1;
    assert.deepEqual(counts, { werewolf: 3, villager: 3, seer: 1, witch: 1, hunter: 1 });
    assert.equal(g.players.length, 9);
    assert.equal(new Set(g.players.map((p) => p.id)).size, 9);
  }
});

test('底牌偏好：每个身份选项都能恰好分给玩家，且其余牌完整', () => {
  for (const pref of ['werewolf', 'seer', 'witch', 'hunter', 'villager']) {
    const g = make(pref, 11);
    assert.equal(g.players[0].role, pref);
    const counts = {};
    for (const p of g.players) counts[p.role] = (counts[p.role] ?? 0) + 1;
    assert.equal(counts.werewolf, 3);
    assert.equal(counts.villager, 3);
  }
  assert.equal(make('random', 3).players[0].isHuman, true);
  assert.equal(make('random', 3).players.slice(1).every((p) => !p.isHuman), true);
});

test('同一 seed 的洗牌完全可复现，不同 seed 会改变底牌', () => {
  assert.deepEqual(make('random', 123).players.map((p) => p.role), make('random', 123).players.map((p) => p.role));
  const roles = new Set(Array.from({ length: 30 }, (_, i) => make('random', i + 1).players[0].role));
  assert.ok(roles.size > 1);
});

test('开局状态：身份揭示阶段，无胜负，无夜晚数据', () => {
  const g = make();
  assert.equal(g.phase, 'roleReveal');
  assert.equal(g.round, 1);
  assert.equal(g.winner, null);
  assert.equal(g.night, null);
  assert.deepEqual(g.potions, { antidote: true, poison: true });
});

test('夜间：普通狼刀正常结算，并写入天明公开记录', () => {
  const g = make('villager', 8);
  E.beginNight(g);
  const target = aliveNonWolves(g)[0];
  E.setWolfTarget(g, target);
  const { deaths } = E.resolveNight(g);
  assert.deepEqual(deaths, [{ id: target, cause: 'wolf' }]);
  assert.equal(E.getPlayer(g, target).alive, false);
  assert.equal(g.phase, 'dawn');
  assert.equal(g.transcript.at(-1).kind, 'dawn');
  assert.deepEqual(g.transcript.at(-1).deaths, [target]);
});

test('夜间：女巫用解药救回狼刀目标，解药只可消耗一次', () => {
  const g = make('villager', 9);
  E.beginNight(g);
  const target = aliveNonWolves(g)[0];
  E.setWolfTarget(g, target);
  E.setWitchAction(g, 'save');
  assert.throws(() => E.setWitchAction(g, 'save'), /每晚|解药/);
  E.resolveNight(g);
  assert.equal(E.getPlayer(g, target).alive, true);
  assert.equal(g.potions.antidote, false);
  assert.deepEqual(g.night.deaths, []);
  assert.deepEqual(g.transcript.at(-1).deaths, []);
});

test('夜间：毒药另起死亡；同一夜不能既救又毒；女巫不能毒自己', () => {
  const g = make('villager', 10);
  E.beginNight(g);
  const wolfTarget = aliveNonWolves(g)[0];
  const witch = E.findRole(g, 'witch');
  const poisonTarget = E.alivePlayers(g).find((p) => p.id !== wolfTarget && p.id !== witch.id).id;
  E.setWolfTarget(g, wolfTarget);
  E.setWitchAction(g, 'poison', poisonTarget);
  assert.throws(() => E.setWitchAction(g, 'save'), /每晚|已经/);
  const { deaths } = E.resolveNight(g);
  assert.equal(deaths.length, 2);
  assert.ok(deaths.some((d) => d.id === wolfTarget && d.cause === 'wolf'));
  assert.ok(deaths.some((d) => d.id === poisonTarget && d.cause === 'poison'));
  assert.equal(g.potions.poison, false);
  assert.throws(() => E.setWitchAction(g, 'poison', poisonTarget), /阶段|女巫|毒药/);
});

test('夜晚：被毒死的猎人不能开枪；被狼刀死的猎人可以开枪', () => {
  const g = make('villager', 20);
  const hunter = E.findRole(g, 'hunter');
  E.beginNight(g);
  E.setWolfTarget(g, aliveNonWolves(g).find((id) => id !== hunter.id));
  E.setWitchAction(g, 'poison', hunter.id);
  E.resolveNight(g);
  assert.equal(E.getPlayer(g, hunter.id).alive, false);
  assert.equal(g.pendingHunter, null);
  assert.throws(() => E.shootHunter(g, 1), /猎人/);

  const g2 = make('villager', 21);
  const h2 = E.findRole(g2, 'hunter');
  E.beginNight(g2);
  E.setWolfTarget(g2, h2.id);
  E.resolveNight(g2);
  assert.deepEqual(g2.pendingHunter, { hunterId: h2.id, trigger: 'night' });
  assert.equal(g2.winner, null, '猎人机会结算前不宣布胜负');
  const victim = E.alivePlayers(g2).find((p) => p.role === 'werewolf').id;
  E.shootHunter(g2, victim);
  assert.equal(E.getPlayer(g2, victim).alive, false);
  assert.equal(g2.pendingHunter, null);
  assert.equal(g2.transcript.at(-1).kind, 'hunter');
});

test('投票：不能投自己，不能少票；唯一最高票被放逐', () => {
  const g = make('villager', 30);
  g.phase = 'vote';
  const alive = E.aliveIds(g);
  const target = alive[1];
  const ballots = alive.map((voterId) => ({ voterId, targetId: voterId === target ? alive[2] : target }));
  const v = E.castVotes(g, ballots);
  assert.equal(v.exiledId, target);
  assert.equal(E.getPlayer(g, target).alive, false);
  assert.equal(g.phase, 'voteResult');
  assert.equal(g.transcript.at(-1).exiledId, target);

  const g2 = make('villager', 31);
  g2.phase = 'vote';
  const a = E.aliveIds(g2);
  assert.throws(() => E.castVotes(g2, a.slice(0, 3).map((voterId) => ({ voterId, targetId: null }))), /每位/);
  assert.throws(() => E.castVotes(g2, a.map((voterId) => ({ voterId, targetId: voterId }))), /自己/);
});

test('投票：平票或全弃票时无人被放逐', () => {
  const g = make('villager', 32);
  g.phase = 'vote';
  const ballots = [
    { voterId: 1, targetId: 2 }, { voterId: 2, targetId: 3 }, { voterId: 3, targetId: 1 },
    { voterId: 4, targetId: 2 }, { voterId: 5, targetId: 2 }, { voterId: 6, targetId: 2 },
    { voterId: 7, targetId: 3 }, { voterId: 8, targetId: 3 }, { voterId: 9, targetId: 3 },
  ];
  const v = E.castVotes(g, ballots);
  assert.equal(v.tie, true);
  assert.equal(v.exiledId, null);

  const g2 = make('villager', 33);
  g2.phase = 'vote';
  const v2 = E.castVotes(g2, E.aliveIds(g2).map((voterId) => ({ voterId, targetId: null })));
  assert.equal(v2.exiledId, null);
  assert.equal(v2.tie, false);
});

test('投票：放逐猎人触发技能，猎人可带人也可放弃', () => {
  const g = make('hunter', 40); // 玩家 1 是猎人
  g.phase = 'vote';
  const others = E.aliveIds(g).filter((id) => id !== 1);
  const ballots = E.aliveIds(g).map((voterId) => ({ voterId, targetId: voterId === 1 ? others[0] : 1 }));
  E.castVotes(g, ballots);
  assert.deepEqual(g.pendingHunter, { hunterId: 1, trigger: 'exile' });
  assert.equal(g.winner, null);
  E.shootHunter(g, others[0]);
  assert.equal(g.transcript.at(-1).kind, 'hunter');
  assert.equal(g.transcript.at(-1).targetId, others[0]);
  assert.equal(E.getPlayer(g, others[0]).alive, false);
});

test('胜负：好人杀光狼；狼人屠民；狼人屠神；狼人绑票', () => {
  const good = make('villager', 50);
  for (const p of good.players.filter((x) => x.role === 'werewolf')) p.alive = false;
  assert.equal(E.computeWinner(good).side, 'good');

  const villager = make('villager', 51);
  for (const p of villager.players.filter((x) => x.role === 'villager')) p.alive = false;
  assert.equal(E.computeWinner(villager).side, 'wolves');
  assert.match(E.computeWinner(villager).reason, /平民/);

  const gods = make('villager', 52);
  for (const p of gods.players.filter((x) => ['seer', 'witch', 'hunter'].includes(x.role))) p.alive = false;
  assert.equal(E.computeWinner(gods).side, 'wolves');
  assert.match(E.computeWinner(gods).reason, /神职/);

  const tie = make('villager', 53);
  // 留下 2 狼 + 1 平民 + 1 神（2 对 2）→ 绑票
  const aliveKeep = new Set([tie.players.find((p) => p.role === 'werewolf').id, tie.players.filter((p) => p.role === 'werewolf')[1].id, tie.players.find((p) => p.role === 'villager').id, tie.players.find((p) => p.role === 'seer').id]);
  for (const p of tie.players) if (!aliveKeep.has(p.id)) p.alive = false;
  assert.equal(E.computeWinner(tie).side, 'wolves');
  assert.match(E.computeWinner(tie).reason, /绑票/);
});

test('完整循环：发言轮到谁、票后进入下一夜并轮次加一', () => {
  const g = make('villager', 60);
  toSpeeches(g);
  assert.equal(g.phase, 'speeches');
  assert.equal(E.currentSpeaker(g), g.speech.order[0]);
  if (E.getPlayer(g, 1).alive) {
    while (E.currentSpeaker(g) !== 1 && g.phase === 'speeches') {
      E.addSpeech(g, E.currentSpeaker(g), '我是好人。');
    }
    if (g.phase === 'speeches') assert.equal(E.currentSpeaker(g), 1);
  }
  finishSpeeches(g);
  assert.equal(g.phase, 'vote');
  assert.equal(g.speech.index, g.speech.order.length);
  assert.throws(() => E.addSpeech(g, 1, '再说一次'), /发言阶段|投票/);

  const alive = E.aliveIds(g);
  const target = alive.find((id) => id !== 1);
  const ballots = alive.map((voterId) => ({ voterId, targetId: voterId === target ? alive.find((id) => id !== target && id !== voterId) : target }));
  const vote = E.castVotes(g, ballots);
  assert.ok(vote.exiledId != null);
  if (!g.pendingHunter) {
    assert.equal(g.phase, 'voteResult');
    if (!g.winner) {
      const before = g.round;
      E.beginNight(g);
      assert.equal(g.round, before + 1);
      assert.equal(g.phase, 'night');
      assert.equal(g.night.wolfTarget, null);
      assert.equal(g.vote, null);
    }
  }
});

test('边界：狼不能刀狼；预言家不能验自己；已出局者不能成为目标', () => {
  const g = make('villager', 70);
  E.beginNight(g);
  const wolf = g.players.find((p) => p.role === 'werewolf');
  const seer = E.findRole(g, 'seer');
  assert.throws(() => E.setWolfTarget(g, wolf.id), /狼队友/);
  assert.throws(() => E.setSeerCheck(g, seer.id), /自己/);
  E.setWolfTarget(g, aliveNonWolves(g)[0]);
  E.resolveNight(g);
  const dead = g.players.find((p) => !p.alive);
  assert.throws(() => E.setWolfTarget(g, dead.id), /阶段/);
});
