import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/engine.js';
import {
  buildPrompt,
  parseAIJson,
  normalizeAIResponse,
  privateBrief,
  publicBrief,
  setAIMemory,
  cleanSpeech,
} from '../public/js/ai.js';

test('parseAIJson：普通 JSON、代码围栏、前后闲话、<think> 都能读出', () => {
  assert.deepEqual(parseAIJson('{"speech":"你好","memory":"观察"}'), { speech: '你好', memory: '观察' });
  assert.deepEqual(parseAIJson('```json\n{"target":3}\n```'), { target: 3 });
  assert.deepEqual(parseAIJson('好的，结果如下：{"target":5,"reason":"像狼"} 以上。'), { target: 5, reason: '像狼' });
  assert.deepEqual(parseAIJson('<think>思忖</think>\n{"action":"none"}'), { action: 'none' });
  assert.equal(parseAIJson('完全不是 JSON'), null);
  assert.equal(parseAIJson('["数组不算对象"]'), null);
});

test('privateBrief：每个 AI 只能看见自己的身份与私密信息', () => {
  const g = E.createGame({ userRole: 'villager', seed: 101 });
  const seer = E.findRole(g, 'seer');
  const wolf = E.findRole(g, 'werewolf');
  const villager = g.players.find((p) => p.role === 'villager' && !p.isHuman);

  const seerText = privateBrief(g, seer.id);
  assert.match(seerText, /预言家/);
  assert.match(seerText, /查验记录/);
  assert.doesNotMatch(seerText, /狼队友/);

  const wolfText = privateBrief(g, wolf.id);
  assert.match(wolfText, /狼队友/);
  assert.match(wolfText, /3号 · 狼人|狼队友/);

  const villagerText = privateBrief(g, villager.id);
  assert.match(villagerText, /平民/);
  assert.doesNotMatch(villagerText, /狼队友|查验记录|你的药/);
});

test('publicBrief：不泄露任何人的身份、死因、夜晚私密行动', () => {
  const g = E.createGame({ userRole: 'villager', seed: 102 });
  E.beginNight(g);
  const hunter = E.findRole(g, 'hunter');
  E.setWolfTarget(g, hunter.id);
  E.resolveNight(g);
  const text = publicBrief(g);
  assert.match(text, /倒牌/);
  assert.doesNotMatch(text, new RegExp(`${hunter.id}号[^\\n]*身份`));
  assert.doesNotMatch(text, /被狼人袭击了|被毒杀|毒药/);
  assert.doesNotMatch(text, /查验结果|seerChecks/);
  for (const p of g.players.filter((x) => x.role !== 'hunter')) {
    assert.doesNotMatch(text.split('\n').filter((l) => l.includes(p.name)).join('\n'), new RegExp(`【${E.ROLE_DEFS[p.role].name}】`));
  }
});

test('buildPrompt：系统提示里含公开记录与自己底牌，且不会给出其他玩家的底牌', () => {
  const g = E.createGame({ userRole: 'villager', seed: 103 });
  const villager = g.players.find((p) => p.role === 'villager' && !p.isHuman);
  const { messages } = buildPrompt('speech', g, villager.id);
  const text = messages.map((m) => m.content).join('\n');
  assert.match(text, new RegExp(`你是 ${villager.id}号「${villager.name}」`));
  assert.match(text, /身份：【平民】/);
  assert.match(text, /只输出 JSON/);
  assert.doesNotMatch(text, /【预言家】|【女巫】|【猎人】|【狼人】/);
  assert.ok(messages.every((m) => ['system', 'user'].includes(m.role)));
});

test('buildPrompt：狼人有狼队友，预言家的查验记录来自 seerChecks', () => {
  const g = E.createGame({ userRole: 'werewolf', seed: 104 });
  E.beginNight(g);
  const wolf = g.players[0];
  const wolfPrompt = buildPrompt('wolf', g, wolf.id).messages.map((m) => m.content).join('\n');
  assert.match(wolfPrompt, /你的狼队友：/);
  const mates = g.players.filter((p) => p.role === 'werewolf' && p.id !== wolf.id).map((p) => p.name);
  for (const name of mates) assert.ok(wolfPrompt.includes(name));

  const g2 = E.createGame({ userRole: 'seer', seed: 105 });
  E.beginNight(g2);
  E.setSeerCheck(g2, 2);
  const check = g2.seerChecks[0];
  const seerPrompt = buildPrompt('speech', g2, 1).messages.map((m) => m.content).join('\n');
  assert.match(seerPrompt, /你的查验记录：第1夜 查验 2号/);
  assert.match(seerPrompt, new RegExp(check.result === 'wolf' ? '狼人' : '好人'));
});

test('buildPrompt：女巫提示带有今晚刀口与药水状态', () => {
  const g = E.createGame({ userRole: 'villager', seed: 106 });
  E.beginNight(g);
  E.setWolfTarget(g, 2);
  const witch = E.findRole(g, 'witch');
  const text = buildPrompt('witch', g, witch.id, { victimId: 2 }).messages.map((m) => m.content).join('\n');
  assert.match(text, /今晚狼人袭击了 2号/);
  assert.match(text, /解药还在/);
  assert.match(text, /毒药还在/);
  assert.match(text, /save/);
});

test('normalizeAIResponse：投票不能投自己、不能投死人；非法返回 null 交给兜底', () => {
  const g = E.createGame({ userRole: 'villager', seed: 107 });
  assert.equal(normalizeAIResponse('vote', g, 1, { target: 1 }), null);
  assert.equal(normalizeAIResponse('vote', g, 1, { target: 99 }), null);
  assert.deepEqual(normalizeAIResponse('vote', g, 1, { target: '3', memory: '先看3号' }), { target: 3, memory: '先看3号' });
  assert.deepEqual(normalizeAIResponse('vote', g, 1, { target: null }), { target: null, memory: '' });
});

test('normalizeAIResponse：女巫药水合法性；猎人 target 可为 null', () => {
  const g = E.createGame({ userRole: 'villager', seed: 108 });
  E.beginNight(g);
  const validVictim = E.alivePlayers(g).find((p) => p.role !== 'werewolf').id;
  E.setWolfTarget(g, validVictim);
  assert.deepEqual(normalizeAIResponse('witch', g, E.findRole(g, 'witch').id, { action: 'save', target: null }).action, 'save');
  assert.equal(normalizeAIResponse('witch', g, E.findRole(g, 'witch').id, { action: 'poison', target: E.findRole(g, 'witch').id }), null);
  g.potions.antidote = false;
  assert.equal(normalizeAIResponse('witch', g, E.findRole(g, 'witch').id, { action: 'save' }), null);
  assert.deepEqual(normalizeAIResponse('hunter', g, 2, { target: null }), { target: null, reason: '' });
  assert.equal(normalizeAIResponse('hunter', g, 2, { target: 2 }), null);
});

test('normalizeAIResponse：狼人不能选狼队友；预言家不能验自己', () => {
  const g = E.createGame({ userRole: 'villager', seed: 109 });
  const wolf = E.findRole(g, 'werewolf');
  const anotherWolf = g.players.find((p) => p.role === 'werewolf' && p.id !== wolf.id);
  assert.equal(normalizeAIResponse('wolf', g, wolf.id, { target: anotherWolf.id }), null);
  assert.equal(normalizeAIResponse('wolf', g, wolf.id, { target: 99 }), null);
  assert.equal(normalizeAIResponse('wolf', g, wolf.id, { target: 1, reason: '先刀旅人' }).target, 1);
  assert.equal(normalizeAIResponse('seer', g, 2, { target: 2 }), null);
});

test('cleanSpeech 去掉说话人前缀与换行；空发言无效', () => {
  assert.equal(cleanSpeech('3号 江晚：我觉得 2号 有问题。\n请看他。'), '我觉得 2号 有问题。 请看他。');
  assert.equal(cleanSpeech('  '), '');
  assert.equal(normalizeAIResponse('speech', E.createGame({ userRole: 'villager', seed: 111 }), 1, { speech: '   ' }), null);
});

test('AI 记忆按玩家分别保存，未设置时私密提示不含别人的备忘', () => {
  const g = E.createGame({ userRole: 'villager', seed: 112 });
  setAIMemory(g, 3, '我怀疑5号，明天跟票');
  assert.match(privateBrief(g, 3), /我怀疑5号/);
  assert.doesNotMatch(privateBrief(g, 4), /我怀疑5号/);
});
