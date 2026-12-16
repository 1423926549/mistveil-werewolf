/**
 * 多人桌 · 本地 AI 任务适配
 *
 * 服务端只发「该席位自己的私密信息」。这里把它拼成旧版 buildPrompt 能吃的临时 state，
 * 然后复用已经测试过的提示词/解析/校验。不要把返回值发回房间或展示给房主以外的玩家。
 */

import { buildPrompt, normalizeAIResponse, parseAIJson } from './ai.js';

export function agentStateFromView(view, seatId, task) {
  const priv = (view.privateSeats || []).find((x) => x.seatId === seatId);
  if (!priv) throw new Error(`没有 ${seatId} 号席位的私密信息`);
  const me = (view.seats || []).find((x) => x.id === seatId);
  if (!me) throw new Error(`没有 ${seatId} 号席位`);
  const wolfTeam = priv.role === 'werewolf' ? new Set([seatId, ...(priv.teammateIds || [])]) : null;
  const players = view.seats.map((s) => ({
    ...s,
    title: s.title || '玩家',
    persona: s.persona || '',
    isHuman: s.kind === 'human',
    // 只为这个 agent 的提示词补上它被允知道的底牌信息；其他席位仍为 null
    role: s.id === seatId ? priv.role : wolfTeam?.has(s.id) ? 'werewolf' : null,
  }));
  return {
    round: view.round,
    transcript: view.transcript || [],
    players,
    seerChecks: priv.seerChecks || [],
    potions: priv.potions || { antidote: false, poison: false },
    night: { wolfTarget: task?.victimId ?? null },
    speech: view.speech ?? null,
    pendingHunter: task?.kind === 'hunter' ? { hunterId: seatId, trigger: task.trigger || 'exile' } : null,
    aiMemory: { [seatId]: { text: priv.memory || '' } },
  };
}

export function buildAgentPrompt(view, task) {
  const st = agentStateFromView(view, task.seatId, task);
  const extra = task.kind === 'witch'
    ? { victimId: task.victimId }
    : task.kind === 'hunter'
      ? { trigger: task.trigger || 'exile' }
      : {};
  return buildPrompt(task.kind, st, task.seatId, extra);
}

export function normalizeAgentResponse(view, task, content) {
  const st = agentStateFromView(view, task.seatId, task);
  return normalizeAIResponse(task.kind, st, task.seatId, parseAIJson(content));
}

/** 本地 Magpie 无响应 / 回复无法解析时的安全兜底（符合规则，不会卡住整局）。 */
export function fallbackAgentAction(view, task) {
  const seatId = task.seatId;
  const allowed = task.allowedTargets || [];
  if (task.kind === 'wolf' || task.kind === 'seer') return { target: allowed[0] ?? null, memory: '先稳住，观察。' };
  if (task.kind === 'witch') return { action: 'none', target: null, memory: '药先留着。' };
  if (task.kind === 'speech') return { speech: '这一轮我先过，听听大家怎么说。', memory: '先听发言。' };
  if (task.kind === 'vote') return { target: allowed[0] ?? null, memory: '先跟一票。' };
  if (task.kind === 'hunter') return { target: null, memory: '' };
  return {};
}
