#!/usr/bin/env node
/**
 * 多人桌面版真实联机验收：
 * - 起一个共享房间服务器 + 两台“电脑”（两个独立同源服务，各自有 /api/magpie/* 代理）
 * - 房主建 6 人房 → 好友用邀请码加入 → 好友补 AI（选非默认模型）→ 房主补 AI → 开局
 * - 两个真实浏览器上下文交替完成自己的夜晚/发言/投票，AI 由各自客户端本地 Magpie 调用
 * - 到终局后截图。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startServer } from '../server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.E2E_OUT || 'screenshots/multi-e2e');
const MAX_MS = Number(process.env.E2E_TIMEOUT_MS || 600000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
  const cache = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  try { for (const n of fs.readdirSync(cache)) if (n.startsWith('chromium-')) candidates.unshift(path.join(cache, n, 'chrome-win', 'chrome.exe')); } catch {}
  return candidates.find((p) => fs.existsSync(p));
}

async function readState(page) {
  return page.evaluate(() => {
    const s = window.__MISTVEIL_MULTI__?.state;
    if (!s) return { boot: true };
    const v = s.view;
    return {
      page: s.page,
      roleRevealOpen: s.roleRevealOpen,
      view: v
        ? {
            status: v.status,
            revision: v.revision,
            round: v.round,
            stage: v.stage?.kind || null,
            you: v.you,
            room: v.room,
            seats: v.seats.map((x) => ({ id: x.id, kind: x.kind, name: x.name, modelId: x.modelId, modelName: x.modelName, ownerName: x.ownerName, isOwnedAI: x.isOwnedAI, isYou: x.isYou, alive: x.alive, role: x.role })),
            tasks: (v.tasks || []).map((t) => ({ id: t.id, seatId: t.seatId, kind: t.kind, allowedTargets: t.allowedTargets || null, victimId: t.victimId ?? null, trigger: t.trigger || null })),
            privateSeats: (v.privateSeats || []).map((p) => ({ seatId: p.seatId, role: p.role, potions: p.potions })),
            winner: v.winner?.side || null,
            transcript: v.transcript?.length || 0,
          }
        : null,
      localOnline: s.local?.online,
      localCount: s.local?.modelCount,
      modal: s.modal?.type || null,
    };
  });
}

async function main() {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const hub = await startServer({ port: 0 });
  const hostBox = hub; // 房东的“电脑”：同源本地 server
  const guestBox = await startServer({ port: 0 });
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
  const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const errors = [];
  const requestedModels = new Set();
  for (const [who, p] of [['host', host], ['guest', guest]]) {
    p.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`); });
    p.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/api/magpie/chat')) {
        try { requestedModels.add(JSON.parse(req.postData() || '{}').model); } catch {}
      }
    });
  }
  let ended = false;
  try {
    await host.goto(`${hostBox.url}/multi.html`, { waitUntil: 'networkidle' });
    await host.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.local?.online, null, { timeout: 15000 });
    await host.locator('#nickname-input').fill('房东阿澈');
    for (let i = 0; i < 3; i += 1) await host.locator('[data-action="seatcount-minus"]').click(); // 9 → 6
    await host.locator('[data-action="create-room"]').click();
    await host.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.page === 'lobby', null, { timeout: 15000 });
    const code = await host.evaluate(() => window.__MISTVEIL_MULTI__.state.view.roomCode);
    console.log('[multi-e2e] 房间', code, '· 房主电脑', hostBox.url, '· 好友电脑', guestBox.url, '· 共享hub', hub.url);
    await host.waitForTimeout(300);
    await host.screenshot({ path: `${OUT}-01-host-lobby.png`, fullPage: true });

    await guest.goto(`${guestBox.url}/multi.html?hub=${encodeURIComponent(hub.url)}&room=${code}`, { waitUntil: 'networkidle' });
    await guest.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.preview?.exists, null, { timeout: 15000 });
    await guest.locator('#nickname-input').fill('好友小满');
    await guest.locator('[data-action="join-room"]').click();
    await guest.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.page === 'lobby', null, { timeout: 15000 });
    await host.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.view?.seats?.[1]?.kind === 'human', null, { timeout: 15000 });
    console.log('[multi-e2e] 好友已用邀请码加入，坐在 2 号位');

    // 好友补 AI：必须允许，而且选一个与房主默认不同的模型
    await guest.locator('[data-action="open-add-ai"][data-seat="3"]').click();
    await guest.waitForSelector('#ai-model-select');
    const guestModels = await guest.locator('#ai-model-select option').evaluateAll((els) => els.map((e) => e.value));
    const alt = guestModels.find((id) => /workbuddy\/deepseek-v4\.1-flash/i.test(id)) || guestModels.find((id) => id !== guestModels[0]);
    await guest.locator('#ai-model-select').selectOption(alt);
    await guest.screenshot({ path: `${OUT}-02-guest-add-ai.png`, fullPage: true });
    await guest.locator('[data-action="confirm-ai"]').click();
    await guest.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.view?.seats?.[2]?.kind === 'ai', null, { timeout: 15000 });
    console.log('[multi-e2e] 好友补了 3号 AI ·', alt);

    // 房主补 4号，再一键补满余下空位
    await host.waitForTimeout(700);
    await host.locator('[data-action="open-add-ai"][data-seat="4"]').click();
    await host.waitForSelector('#ai-model-select');
    await host.locator('[data-action="confirm-ai"]').click();
    await host.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.view?.seats?.[3]?.kind === 'ai', null, { timeout: 15000 });
    await host.locator('[data-action="fill-ai"]').click();
    await host.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.view?.seats.every((s) => s.kind !== 'empty'), null, { timeout: 15000 });
    await host.waitForTimeout(700);
    await host.screenshot({ path: `${OUT}-03-host-full-lobby.png`, fullPage: true });
    const seats = (await readState(host)).view.seats;
    console.log('[multi-e2e] 补位后：', seats.map((s) => `${s.id}:${s.kind}:${s.modelName || ''}:${s.ownerName || ''}`).join(' | '));
    if (new Set(seats.filter((s) => s.kind === 'ai').map((s) => s.modelId || s.modelName)).size < 2) throw new Error('没有验证到不同 AI 模型');

    await host.locator('[data-action="start-game"]').click();
    await host.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.page === 'game', null, { timeout: 15000 });
    await guest.waitForFunction(() => window.__MISTVEIL_MULTI__?.state.page === 'game', null, { timeout: 15000 });
    console.log('[multi-e2e] 开局！两个真人 + 4 个 AI（不同模型）');

    const started = Date.now();
    const shots = new Set();
    const shotOnce = async (page, name, full = false) => { if (!shots.has(name)) { shots.add(name); await page.screenshot({ path: `${OUT}-${name}.png`, fullPage: full }); } };
    let acted = { host: 0, guest: 0 };
    let lastLog = 0;

    while (Date.now() - started < MAX_MS) {
      const before = await Promise.all([readState(host), readState(guest)]);
      if (before.every((s) => s.view?.status === 'finished')) { ended = true; break; }

      for (const [who, page, snap] of [['host', host, before[0]], ['guest', guest, before[1]]]) {
        if (snap.roleRevealOpen) {
          await page.locator('[data-action="role-ack"]').click().catch(() => {});
          await page.waitForTimeout(80);
          if (who === 'host') await shotOnce(page, '04-host-role');
          continue;
        }
        if (!snap.view || snap.view.status !== 'playing') continue;
        const myTask = snap.view.tasks.find((t) => t.seatId === snap.view.you.seatId);
        if (!myTask) continue;
        if (myTask.kind === 'speech') {
          if (who === 'host') await shotOnce(page, '05-host-speech');
          const priv = snap.view.privateSeats.find((p) => p.seatId === snap.view.you.seatId);
          let text;
          if (priv?.role === 'seer') text = '我是预言家，昨晚的查验信息我会结合发言说清楚。请大家先听我的。';
          else if (priv?.role === 'werewolf') text = '我是好人，昨晚睡得挺安稳。我听下来觉得大家还要多聊聊，先不急着下结论。';
          else text = '我认真听完了前面的发言，暂时还没有确定的狼坑。我先听听后面的人怎么说。';
          await page.locator('#speech-input').fill(text);
          await page.locator('[data-action="speech-submit"]').click();
          acted[who] += 1;
        } else if (myTask.kind === 'witch') {
          if (who === 'host') await shotOnce(page, '06-host-witch');
          const save = page.locator('[data-action="witch-save"]');
          if (await save.isEnabled()) await save.click(); else await page.locator('[data-action="witch-none"]').click();
          acted[who] += 1;
        } else if (myTask.kind === 'target' || myTask.kind === 'wolf' || myTask.kind === 'seer' || myTask.kind === 'vote' || myTask.kind === 'hunter') {
          if (myTask.kind === 'vote') {
            if (who === 'host') await shotOnce(page, '07-host-vote');
            const alive = snap.view.seats.filter((s) => s.alive).map((s) => s.id);
            const first = alive[0];
            const target = first === snap.view.you.seatId ? (alive.find((x) => x !== first) ?? null) : first;
            await page.locator(`[data-action="pick-target"][data-id="${target}"]`).click();
            await page.locator('[data-action="confirm-target"]').click();
            acted[who] += 1;
          } else if (myTask.kind === 'hunter') {
            await page.locator('[data-action="prompt-skip"]').click();
            acted[who] += 1;
          } else {
            if (who === 'host') await shotOnce(page, '05-host-night');
            const target = myTask.allowedTargets[0];
            await page.locator(`[data-action="pick-target"][data-id="${target}"]`).click();
            await page.locator('[data-action="confirm-target"]').click();
            acted[who] += 1;
          }
        }
      }
      if (Date.now() - lastLog > 20000) {
        lastLog = Date.now();
        console.log('[multi-e2e] ...', before.map((s) => s.view ? `${s.view.status}/${s.view.stage}/r${s.view.round}/t${s.view.transcript}` : 'boot').join(' | '), JSON.stringify(acted));
      }
      await sleep(260);
    }
    if (!ended) throw new Error(`multi e2e timeout · ${JSON.stringify(await Promise.all([readState(host), readState(guest)]))}`);
    await sleep(500);
    const hs = await readState(host); const gs = await readState(guest);
    await host.screenshot({ path: `${OUT}-08-host-result.png`, fullPage: true });
    await guest.screenshot({ path: `${OUT}-09-guest-result.png`, fullPage: true });
    console.log('[multi-e2e] RESULT host', hs.view.winner, 'round', hs.view.round, 'transcript', hs.view.transcript, '· guest', gs.view.winner);
    console.log('[multi-e2e] 真人操作次数', JSON.stringify(acted), '· elapsed', Math.round((Date.now() - started) / 1000) + 's');
    console.log('[multi-e2e] 浏览器实际调用的本地 Magpie 模型:', [...requestedModels].join(', '));
    if (requestedModels.size < 2) throw new Error('应至少有两个不同模型实际被调用');
    // 整盘记录导出：终局 → 打开导出弹窗 → 真下载 Markdown + JSON
    if (await guest.locator('[data-action="open-export"]').count() === 0) throw new Error('终局页缺少导出整盘记录入口');
    await host.locator('[data-action="open-export"]').click();
    await host.waitForSelector('.mexport-preview');
    await host.screenshot({ path: `${OUT}-10-export-modal.png`, fullPage: true });
    const [dlMd] = await Promise.all([host.waitForEvent('download'), host.locator('[data-action="export-record-md"]').click()]);
    const mdText = fs.readFileSync(await dlMd.path(), 'utf8');
    fs.writeFileSync(path.join(ROOT, 'tmp', `e2e-export-${code}.md`), mdText);
    for (const needle of ['# 雾隐镇 · 整盘记录', '## 座次与底牌', '## 逐轮记录', '狼人刀口', '预言家查验', '## AI 镇民的私语']) {
      if (!mdText.includes(needle)) throw new Error(`导出 Markdown 缺少「${needle}」`);
    }
    const [dlJson] = await Promise.all([host.waitForEvent('download'), host.locator('[data-action="export-record-json"]').click()]);
    const jsonText = fs.readFileSync(await dlJson.path(), 'utf8');
    const rec = JSON.parse(jsonText);
    fs.writeFileSync(path.join(ROOT, 'tmp', `e2e-export-${code}.json`), jsonText);
    if (rec.schema !== 'mistveil.game-record' || rec.players.length !== 6 || rec.rounds.length < 1) throw new Error('导出 JSON 结构不完整');
    if (!rec.rounds[0].night || typeof rec.rounds[0].night.wolfTarget !== 'number') throw new Error('导出 JSON 缺第1夜夜行动');
    console.log(`[multi-e2e] 导出整盘记录 OK: md ${mdText.length} chars / ${mdText.split('\n').length} lines · json ${jsonText.length} bytes · ${rec.rounds.length} rounds · 文件名 ${dlMd.suggestedFilename()}`);
    if (errors.length) { console.log('[multi-e2e] browser errors', errors); throw new Error('browser errors'); }
    console.log('[multi-e2e] PASS');
  } catch (err) {
    console.error('[multi-e2e] FAIL', err?.stack || err);
    try { await host.screenshot({ path: `${OUT}-error-host.png`, fullPage: true }); } catch {}
    try { await guest.screenshot({ path: `${OUT}-error-guest.png`, fullPage: true }); } catch {}
    console.error('host state', JSON.stringify(await readState(host)).slice(0, 2000));
    console.error('guest state', JSON.stringify(await readState(guest)).slice(0, 2000));
    console.error(errors);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await new Promise((r) => guestBox.server.close(r));
    await new Promise((r) => hub.server.close(r));
  }
}

void main();
