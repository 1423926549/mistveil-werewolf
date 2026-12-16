/**
 * 雾隐镇多人桌 · 可变人数配置与 18 位可入席的 AI 镇民
 * 服务端与浏览器共用，纯数据、无 DOM。
 */

export const COUNT_MIN = 6;
export const COUNT_MAX = 18;

export const AI_ROSTER = [
  { name: '沈砚', title: '律师', persona: '冷峻缜密，说话像在陈述案卷；习惯先列证据，再下判断。' },
  { name: '江晚', title: '诗人', persona: '敏感浪漫，常从语气和细节判断人心，说话带一点比喻。' },
  { name: '顾北', title: '记者', persona: '直率犀利，喜欢追问矛盾，发言短促有力。' },
  { name: '白露', title: '医生', persona: '温柔克制，逻辑清楚，不喜欢没有依据的指控。' },
  { name: '程野', title: '钟表匠', persona: '固执严谨，重时间线与票型，不轻信直觉。' },
  { name: '宋辞', title: '茶客', persona: '爱开玩笑，松弛敏锐，用轻松语气点破破绽。' },
  { name: '林雾', title: '画师', persona: '安静敏锐，观察细节，讲话有画面感。' },
  { name: '唐果', title: '学生', persona: '活泼直白，容易紧张但敢说，常凭直觉带队。' },
  { name: '陆川', title: '建筑师', persona: '讲究结构，爱把每个人的发言拆成前提与结论。' },
  { name: '苏禾', title: '花店老板', persona: '温柔细腻，善从情绪和措辞的变化里听出不对劲。' },
  { name: '温宁', title: '图书管理员', persona: '安静谨慎，说话有耐心，喜欢核对前后矛盾。' },
  { name: '梁声', title: '电台主播', persona: '声音好听，擅长带节奏，爱用排比和反问。' },
  { name: '乔安', title: '巡夜人', persona: '沉默寡言，直觉很准，常一句话点破关键。' },
  { name: '闻溪', title: '茶商', persona: '八面玲珑，语气客气，算票像算账一样清楚。' },
  { name: '阿桐', title: '修表学徒', persona: '年轻认真，爱抠时间线，容易被老手带偏。' },
  { name: '小满', title: '邮差', persona: '记性好，全镇的闲话都知道一点，说话轻快。' },
  { name: '顾雪', title: '摄影师', persona: '眼尖，对微表情敏感，喜欢用画面比喻。' },
  { name: '沈青', title: '戏剧演员', persona: '爱演戏，语气夸张，真假难辨。' },
];

export function countIsValid(count) {
  return Number.isInteger(count) && count >= COUNT_MIN && count <= COUNT_MAX;
}

/**
 * 可变人数的身份配置：
 * - 狼人数：至少 2，约为人数三分之一；
 * - 神职：6 人为预言家+女巫，7 人起加入猎人；
 * - 其余为平民，保证至少 1 位平民。
 * 9 人时正好回到 3 狼 / 3 民 / 预言家 / 女巫 / 猎人。
 */
export function roleComposition(count) {
  if (!countIsValid(count)) throw new Error(`人数必须在 ${COUNT_MIN}–${COUNT_MAX} 之间`);
  const wolves = Math.max(2, Math.floor(count / 3));
  const gods = count >= 7 ? ['seer', 'witch', 'hunter'] : ['seer', 'witch'];
  const villagers = count - wolves - gods.length;
  return { total: count, wolves, gods, villagers };
}

export function buildRoleDeck(count) {
  const c = roleComposition(count);
  return [
    ...Array(c.wolves).fill('werewolf'),
    ...c.gods,
    ...Array(c.villagers).fill('villager'),
  ];
}

export function compositionText(count) {
  const c = roleComposition(count);
  return `狼人 ×${c.wolves} · 平民 ×${c.villagers} · ${c.gods.map((r) => (r === 'seer' ? '预言家' : r === 'witch' ? '女巫' : '猎人')).join(' / ')}`;
}

export function personaForSeat(seatId) {
  const index = (Number(seatId) - 1) % AI_ROSTER.length;
  return AI_ROSTER[index];
}
