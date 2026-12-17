/**
 * 雾隐镇 · 整盘记录（纯函数，无 DOM）
 *
 * buildGameRecord(view)  → 结构化 JSON 对象（schema: mistveil.game-record, version 1）
 * recordToMarkdown(record) → 人可读的 .md 全文
 *
 * 输入是终局后的 room view：必须 status==='finished'。终局前没有任何夜行动记录。
 */

import { ROLE_DEFS } from './engine.js';

const CAUSE = {
  wolf: '被狼人袭击',
  poison: '被女巫毒杀',
  exile: '被放逐',
  hunter: '被猎人带走',
};

function iso(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function seatMap(view) {
  return new Map((view.seats || []).map((s) => [s.id, s]));
}

function sideLabel(side) {
  return side === 'good' ? '好人阵营' : side === 'wolves' ? '狼人阵营' : String(side || '—');
}

/**
 * 把终局 view 规整成随导出通用的结构。
 * @param {object} view 终局后的 view（view.status === 'finished'）
 * @param {{exportedAt?: string, exportedBy?: string}} [meta]
 */
export function buildGameRecord(view, meta = {}) {
  if (!view || view.status !== 'finished' || !view.winner) throw new Error('只有已结束的对局才能导出整盘记录');
  const seats = view.seats || [];
  const byId = seatMap(view);
  const w = view.winner;

  const players = seats.map((s) => {
    const d = ROLE_DEFS[s.role] || {};
    return {
      seat: s.id,
      name: s.name,
      kind: s.kind, // human | ai
      kindLabel: s.kind === 'ai' ? 'AI' : '真人',
      role: s.role,
      roleName: d.name || s.role,
      camp: d.camp || null,
      campName: d.campName || null,
      alive: Boolean(s.alive),
      deathRound: s.deathRound ?? null,
      deathCause: s.deathCause ?? null,
      ownerName: s.ownerName ?? null,
      modelId: s.modelId ?? null,
      modelName: s.modelName ?? null,
    };
  });

  const maxRound = Math.max(view.round || 1, ...(view.transcript || []).map((e) => e.round || 0), ...(view.nightRecords || []).map((n) => n.round || 0));
  const rounds = Array.from({ length: maxRound }, (_, i) => ({ round: i + 1, night: null, dawn: null, order: [], speeches: [], vote: null, hunters: [] }));
  for (const n of view.nightRecords || []) {
    const r = rounds[(n.round || 1) - 1];
    if (r) r.night = { ...n };
  }
  for (const e of view.transcript || []) {
    const r = rounds[(e.round || 1) - 1];
    if (!r) continue;
    if (e.kind === 'dawn') r.dawn = { deaths: [...(e.deaths || [])] };
    else if (e.kind === 'order') r.order = [...(e.order || [])];
    else if (e.kind === 'speech') r.speeches.push({ speakerId: e.speakerId, speakerName: byId.get(e.speakerId)?.name || '', text: e.text });
    else if (e.kind === 'vote') r.vote = { ballots: (e.ballots || []).map((b) => ({ ...b })), tally: { ...(e.tally || {}) }, exiledId: e.exiledId ?? null, tie: Boolean(e.tie) };
    else if (e.kind === 'hunter') r.hunters.push({ hunterId: e.hunterId, targetId: e.targetId ?? null });
  }

  return {
    schema: 'mistveil.game-record',
    version: 1,
    exportedAt: meta.exportedAt || new Date().toISOString(),
    exportedBy: meta.exportedBy || view.you?.nickname || '',
    room: {
      code: view.roomCode || view.room?.code || '',
      seatCount: view.room?.seatCount || seats.length,
      hostName: view.room?.hostName || '',
      createdAt: iso(view.room?.createdAt),
      startedAt: iso(view.room?.startedAt),
      finishedAt: iso(view.room?.finishedAt),
    },
    result: {
      winnerSide: w.side,
      winnerLabel: sideLabel(w.side),
      reason: w.reason || '',
      finalRound: view.round || maxRound,
    },
    players,
    rounds,
    aiMemories: (view.memories || []).map((m) => ({ seatId: m.seatId, text: m.text })),
    transcript: view.transcript || [],
  };
}

function md(text) {
  return String(text ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function nm(id, byId) {
  const s = byId.get(id);
  return `${id}号 ${s?.name || '?'}`;
}

function causeText(p) {
  if (p.alive) return '活到最后';
  const cause = p.deathCause ? CAUSE[p.deathCause] || p.deathCause : '';
  return `第 ${p.deathRound ?? '?'} 天离场${cause ? `（${cause}）` : ''}`;
}

/**
 * @param {ReturnType<typeof buildGameRecord>} record
 * @returns {string}
 */
export function recordToMarkdown(record) {
  const byId = new Map(record.players.map((p) => [p.seat, p]));
  const lines = [];
  lines.push('# 雾隐镇 · 整盘记录');
  lines.push('');
  lines.push(`**房间：** ${record.room.code}　**人数：** ${record.room.seatCount} 人　**房主：** ${md(record.room.hostName)}`);
  lines.push('');
  lines.push(`**结局：** ${record.result.winnerLabel}胜利 — ${md(record.result.reason)}`);
  lines.push('');
  lines.push(`**终局轮次：** 第 ${record.result.finalRound} 天　**导出时间：** ${record.exportedAt}${record.exportedBy ? `　**导出者：** ${md(record.exportedBy)}` : ''}`);
  lines.push('');
  lines.push('## 座次与底牌');
  lines.push('');
  lines.push('| 号位 | 座民 | 类型 | 底牌 | 阵营 | 模型 / 来源 | 结局 |');
  lines.push('|---:|---|---|---|---|---|---|');
  for (const p of [...record.players].sort((a, b) => a.seat - b.seat)) {
    const model = p.kind === 'ai' ? `${p.modelName || p.modelId || 'AI'}${p.ownerName ? ` · ${md(p.ownerName)} 的 Magpie` : ''}` : '真人';
    lines.push(`| ${p.seat} | ${md(p.name)} | ${p.kindLabel} | ${md(p.roleName)} | ${md(p.campName || '')} | ${model} | ${causeText(p)} |`);
  }
  lines.push('');
  lines.push('## 逐轮记录');
  for (const r of record.rounds) {
    lines.push('');
    lines.push(`### 第 ${r.round} 夜`);
    if (!r.night) {
      lines.push('- （无夜间记录）');
    } else {
      const n = r.night;
      const proposed = (n.wolfProposals || []);
      if (proposed.length) lines.push(`- **狼人提名：** ${proposed.map((p) => `${nm(p.seatId, byId)} → ${nm(p.targetId, byId)}${p.reason ? `（${md(p.reason)}）` : ''}`).join('；')}`);
      lines.push(`- **狼人刀口：** ${n.wolfTarget != null ? nm(n.wolfTarget, byId) : '—'}`);
      if (n.seerChecks && n.seerChecks.length) lines.push(`- **预言家查验：** ${n.seerChecks.map((c) => `${nm(c.seatId, byId)} 查验 ${nm(c.targetId, byId)} → ${c.result === 'wolf' ? '狼人' : '好人'}`).join('；')}`);
      if (n.witchAction === 'save') lines.push(`- **女巫：** 使用解药，救下 ${n.wolfTarget != null ? nm(n.wolfTarget, byId) : '—'}`);
      else if (n.witchAction === 'poison') lines.push(`- **女巫：** 使用毒药，毒杀 ${n.poisonTarget != null ? nm(n.poisonTarget, byId) : '—'}`);
      else lines.push('- **女巫：** 按兵不动');
      const dd = (n.deaths || []).map((d) => `${nm(d.seatId, byId)}（${CAUSE[d.cause] || d.cause}）`);
      lines.push(`- **天亮：** ${dd.length ? dd.join('、') + ' 倒牌' : '平安夜，无人离场'}`);
    }

    lines.push('');
    lines.push(`### 第 ${r.round} 天`);
    if (!r.dawn) lines.push('- （未进入白天）');
    if (r.order?.length) lines.push(`- **发言顺序：** ${r.order.map((id) => nm(id, byId)).join(' → ')}`);
    if (r.speeches?.length) {
      lines.push('- **发言：**');
      for (const sp of r.speeches) lines.push(`  - **${nm(sp.speakerId, byId)}：** ${md(sp.text)}`);
    } else if (r.dawn) lines.push('- **发言：** （无发言）');
    if (r.vote) {
      const v = r.vote;
      lines.push(`- **放逐投票：** ${v.ballots.map((b) => `${nm(b.voterId, byId)} → ${b.targetId == null ? '弃票' : nm(b.targetId, byId)}`).join('；')}`);
      const tally = Object.entries(v.tally || {}).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${nm(Number(id), byId)} ${n} 票`).join('，');
      lines.push(`- **计票：** ${tally || '无人得票'}`);
      lines.push(`- **结果：** ${v.exiledId != null ? `${nm(v.exiledId, byId)} 被放逐` : v.tie ? '平票，无人被放逐' : '无人被放逐'}`);
    }
    for (const h of r.hunters || []) lines.push(`- **猎人技能：** ${nm(h.hunterId, byId)} ${h.targetId == null ? '放下了猎枪' : `开枪带走 ${nm(h.targetId, byId)}`}`);
  }
  lines.push('');
  lines.push('## AI 镇民的私语');
  lines.push('');
  if (!record.aiMemories?.length) lines.push('- （没有 AI 私语）');
  for (const m of record.aiMemories || []) {
    const p = byId.get(m.seatId);
    lines.push(`- **${nm(m.seatId, byId)}（${p?.roleName || ''}）：** “${md(m.text)}”`);
  }
  lines.push('');
  lines.push('---');
  lines.push('由雾隐镇 · 多人桌导出 · 数据仅包含本局已公开/终局揭晓的内容');
  return lines.join('\n') + '\n';
}

export function safeFilename(code, ext) {
  return `mistveil-${String(code || 'record').replace(/[^A-Za-z0-9_-]/g, '') || 'record'}-record.${ext}`;
}
