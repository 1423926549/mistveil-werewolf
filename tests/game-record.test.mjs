import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGameRecord, recordToMarkdown, safeFilename } from '../public/js/game-record.js';

function finalView() {
  return {
    status: 'finished', roomCode: 'ABC123', round: 2, you: { nickname: '房东' },
    room: { seatCount: 6, hostName: '房东', createdAt: Date.UTC(2026, 11, 17, 4), startedAt: Date.UTC(2026, 11, 17, 4, 1), finishedAt: Date.UTC(2026, 11, 17, 4, 10) },
    winner: { side: 'good', reason: '最后一只狼倒在晨雾里。' },
    seats: [
      { id: 1, name: '房东', kind: 'human', role: 'seer', camp: 'good', alive: true, deathRound: null, deathCause: null, ownerName: '房东' },
      { id: 2, name: '江晚', kind: 'ai', role: 'werewolf', camp: 'wolf', alive: false, deathRound: 1, deathCause: 'exile', ownerName: '好友', modelId: 'auto/x', modelName: 'Model X' },
      { id: 3, name: '顾北', kind: 'ai', role: 'villager', camp: 'good', alive: false, deathRound: 1, deathCause: 'wolf', ownerName: '房东', modelId: 'workbuddy/y', modelName: 'Model Y' },
      { id: 4, name: '白露', kind: 'ai', role: 'witch', camp: 'good', alive: true, deathRound: null, deathCause: null, ownerName: '好友', modelId: 'auto/x', modelName: 'Model X' },
    ],
    transcript: [
      { round: 1, kind: 'dawn', deaths: [3] },
      { round: 1, kind: 'order', order: [1, 2, 4] },
      { round: 1, kind: 'speech', speakerId: 1, text: '我是预言家。' },
      { round: 1, kind: 'vote', ballots: [{ voterId: 1, targetId: 2 }, { voterId: 2, targetId: null }, { voterId: 4, targetId: 2 }], tally: { 2: 2 }, exiledId: 2, tie: false },
      { round: 1, kind: 'hunter', hunterId: 2, targetId: null },
    ],
    nightRecords: [
      { round: 1, wolfProposals: [{ seatId: 2, targetId: 3, reason: '刀平民' }], wolfTarget: 3, seerChecks: [{ seatId: 1, targetId: 2, result: 'wolf' }], witchAction: 'none', poisonTarget: null, saved: false, deaths: [{ seatId: 3, cause: 'wolf' }] },
    ],
    memories: [{ seatId: 2, text: '我是狼，先藏好。' }],
  };
}

test('buildGameRecord：终局 view 变为带 schema 的整盘记录', () => {
  const r = buildGameRecord(finalView(), { exportedAt: '2026-12-17T05:00:00.000Z', exportedBy: '房东' });
  assert.equal(r.schema, 'mistveil.game-record');
  assert.equal(r.version, 1);
  assert.equal(r.room.code, 'ABC123');
  assert.equal(r.result.winnerSide, 'good');
  assert.equal(r.result.winnerLabel, '好人阵营');
  assert.equal(r.players.length, 4);
  assert.equal(r.players[1].roleName, '狼人');
  assert.equal(r.players[1].deathCause, 'exile');
  assert.equal(r.rounds.length, 2);
  assert.equal(r.rounds[0].night.wolfTarget, 3);
  assert.equal(r.rounds[0].speeches[0].text, '我是预言家。');
  assert.equal(r.rounds[0].vote.exiledId, 2);
  assert.equal(r.rounds[0].hunters[0].hunterId, 2);
  assert.equal(r.aiMemories[0].text, '我是狼，先藏好。');
  assert.ok(r.room.startedAt.startsWith('2026-12-17T04:01:00'));
});

test('buildGameRecord：非 finished 或没有 winner 就拒绝导出', () => {
  assert.throws(() => buildGameRecord({ status: 'playing', winner: null }), /已结束/);
  assert.throws(() => buildGameRecord({ status: 'finished', winner: null }), /已结束/);
});

test('recordToMarkdown：包含底牌表、逐轮夜行动/发言/投票/猎人/AI 私语', () => {
  const r = buildGameRecord(finalView(), { exportedAt: '2026-12-17T05:00:00.000Z', exportedBy: '房东' });
  const md = recordToMarkdown(r);
  for (const needle of ['# 雾隐镇 · 整盘记录', '## 座次与底牌', '| 1 | 房东 | 真人 | 预言家', '第 1 夜', '狼人提名', '狼人刀口', '预言家查验', '女巫', '第 1 天', '发言顺序', '我是预言家。', '放逐投票', '被放逐', '猎人技能', 'AI 镇民的私语', '我是狼，先藏好。', '好人阵营胜利']) {
    assert.ok(md.includes(needle), `markdown 应包含 ${needle}`);
  }
  assert.ok(md.endsWith('\n'));
});

test('recordToMarkdown：可读处理空记录与换行；safeFilename 只保留安全字符', () => {
  const r = buildGameRecord(finalView());
  r.rounds = [{ round: 1, night: null, dawn: null, order: [], speeches: [], vote: null, hunters: [] }];
  r.aiMemories = [];
  const md = recordToMarkdown(r);
  assert.ok(md.includes('（无夜间记录）'));
  assert.ok(md.includes('（没有 AI 私语）'));
  assert.equal(safeFilename('ABC/12 3', 'md'), 'mistveil-ABC123-record.md');
  assert.equal(safeFilename('ABC123', 'json'), 'mistveil-ABC123-record.json');
});

test('buildGameRecord：缺 nightRecords 也能导出（兼容旧终局）', () => {
  const v = finalView(); delete v.nightRecords;
  const r = buildGameRecord(v);
  assert.equal(r.rounds[0].night, null);
  assert.ok(recordToMarkdown(r).includes('（无夜间记录）'));
});
