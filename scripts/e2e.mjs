#!/usr/bin/env node
/**
 * 真实浏览器端到端验收：启动本服务 → 选一名人类身份 → 与本地 Magpie AI 完整打完一局 → 截图留档。
 *
 * 用法：node scripts/e2e.mjs
 * 环境变量：
 *   E2E_ROLE=seer|witch|hunter|werewolf|villager|random  （默认 seer）
 *   E2E_OUT=屏幕截图前缀路径（默认 screenshots/e2e）
 * 需要：本机 Magpie 网关（127.0.0.1:3425）已启动；已安装 playwright-core 与可用的 Chromium/Chrome。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startServer } from '../server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.E2E_OUT || 'screenshots/e2e');
const ROLE = process.env.E2E_ROLE || 'seer';
const MAX_MS = Number(process.env.E2E_TIMEOUT_MS || 660000);

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ];
  const cache = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  try {
    for (const name of fs.readdirSync(cache)) {
      if (name.startsWith('chromium-')) candidates.unshift(path.join(cache, name, 'chrome-win', 'chrome.exe'));
    }
  } catch {}
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return undefined;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function snapshot(page) {
  return page.evaluate(() => {
    const a = window.__MISTVEIL__?.app;
    if (!a) return { view: 'boot' };
    const g = a.game;
    if (!g) return { view: a.view };
    return {
      view: a.view,
      phase: g.phase,
      round: g.round,
      winner: g.winner ? g.winner.side : null,
      fatal: a.fatal ? a.fatal.message : null,
      prompt: a.prompt
        ? {
            kind: a.prompt.kind,
            purpose: a.prompt.purpose || null,
            candidates: a.prompt.candidates || null,
            victimId: a.prompt.victimId || null,
            result: a.prompt.result || null,
            targetId: a.prompt.targetId || null,
          }
        : null,
      loading: a.loading ? a.loading.title : null,
      role: g.players[0].role,
      alive: g.players.filter((p) => p.alive).length,
    };
  });
}

async function main() {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const { server, url } = await startServer({ port: 0 });
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  let runError = null;
  const shots = new Set();
  const shotOnce = async (name, fullPage = false) => {
    if (shots.has(name)) return;
    shots.add(name);
    await page.screenshot({ path: `${OUT}-${name}.png`, fullPage });
  };

  try {
    await page.goto(url, { waitUntil: 'networkidle' });
    const status = await page.evaluate(() => window.__MISTVEIL__.app.status);
    if (!status?.online) throw new Error('本地 Magpie 没有连接，无法进行真实 E2E');
    console.log(`[e2e] server ${url} · Magpie ${status.gateway?.version} · ${status.modelCount} models · role=${ROLE}`);
    await shotOnce('00-landing', true);

    await page.locator('[data-action="go-setup"]').click();
    await page.waitForTimeout(250);
    await page.locator(`[data-action="pick-role"][data-role="${ROLE}"]`).click();
    await shotOnce('01-setup', true);
    await page.locator('[data-action="start-game"]').click();
    await page.waitForSelector('.role-card');
    await shotOnce('02-role');

    await page.locator('[data-action="confirm-role"]').click();
    const started = Date.now();
    let handled = 0;
    let sawSpeech = 0;
    let sawVoteResult = 0;
    let lastLog = Date.now();

    while (Date.now() - started < MAX_MS) {
      const s = await snapshot(page);
      if (s.fatal) throw new Error(`游戏异常：${s.fatal}`);
      if (s.view === 'result') break;
      if (s.prompt) {
        handled += 1;
        if (s.prompt.kind === 'target') {
          if (s.prompt.purpose === 'seer' || s.prompt.purpose === 'wolf') await shotOnce('03-night-prompt');
          if (s.prompt.purpose === 'vote') await shotOnce('04-vote-prompt');
          let chosen = null;
          if (s.prompt.purpose === 'hunter' && Math.random() < 0.35) {
            await page.locator('[data-action="prompt-skip"]').click();
          } else {
            chosen = s.prompt.candidates[Math.floor(Math.random() * s.prompt.candidates.length)];
            await page.locator(`[data-action="pick-target"][data-id="${chosen}"]`).click();
            await page.locator('[data-action="confirm-target"]').click();
          }
          console.log(`[e2e] ${s.phase} target(${s.prompt.purpose || '?'}) -> ${chosen ?? 'pass'} · round ${s.round} · alive ${s.alive}`);
        } else if (s.prompt.kind === 'inspection') {
          await shotOnce('03b-inspection');
          await page.locator('[data-action="prompt-continue"]').click();
          console.log(`[e2e] seer check ${s.prompt.targetId} -> ${s.prompt.result}`);
        } else if (s.prompt.kind === 'speech') {
          sawSpeech += 1;
          const text = await page.evaluate(() => {
            const g = window.__MISTVEIL__.app.game;
            const me = g.players[0];
            if (me.role === 'seer' && g.seerChecks.length) {
              const c = g.seerChecks[g.seerChecks.length - 1];
              return `我是预言家，昨晚我查验了${c.targetId}号，结果是${c.result === 'wolf' ? '狼人' : '好人'}。请大家先听我的信息，再结合后面的发言判断。`;
            }
            if (me.role === 'werewolf') return '我是好人，听完前面几位的发言，我觉得大家的逻辑都还有道理。我先听听后面的人怎么说。';
            return '我听完了前面的发言，暂时还没有确定的狼坑。我先听听后面的人怎么说，再把票记在心里。';
          });
          await page.locator('#speech-input').fill(text);
          await shotOnce('05-speech');
          await page.locator('[data-action="speech-submit"]').click();
          console.log(`[e2e] my speech ${sawSpeech} (round ${s.round})`);
        } else if (s.prompt.kind === 'witch') {
          await shotOnce('03c-witch');
          const save = page.locator('[data-action="witch-save"]');
          if (await save.isEnabled()) await save.click();
          else await page.locator('[data-action="witch-none"]').click();
          console.log(`[e2e] witch action (victim ${s.prompt.victimId})`);
        } else if (s.prompt.kind === 'notice' || s.prompt.kind === 'voteResult') {
          if (s.prompt.kind === 'voteResult') {
            sawVoteResult += 1;
            await shotOnce('06-vote-result');
          }
          await page.locator('[data-action="prompt-continue"]').click();
        } else {
          throw new Error(`未处理的提示类型：${s.prompt.kind}`);
        }
      } else if (Date.now() - lastLog > 25000) {
        lastLog = Date.now();
        console.log(`[e2e] ... ${s.phase} · round ${s.round} · ${s.loading || 'thinking'}`);
      }
      await page.waitForTimeout(110);
    }

    if (Date.now() - started >= MAX_MS) throw new Error('E2E 超时');
    await page.waitForTimeout(350);
    const final = await page.evaluate(() => {
      const a = window.__MISTVEIL__.app;
      const g = a.game;
      return {
        view: a.view,
        winner: g?.winner?.side,
        round: g?.round,
        transcript: g?.transcript?.length,
        speeches: g?.transcript?.filter((e) => e.kind === 'speech').length,
        roles: g?.players?.map((p) => ({ id: p.id, role: p.role, alive: p.alive })),
      };
    });
    await page.screenshot({ path: `${OUT}-07-result.png`, fullPage: true });
    console.log('[e2e] RESULT', JSON.stringify(final));
    console.log(`[e2e] interactions=${handled} · voice prompts=${sawSpeech} · vote rounds=${sawVoteResult} · elapsed=${Math.round((Date.now() - started) / 1000)}s`);
    if (final.view !== 'result' || !final.winner) throw new Error('未抵达终局');
    if (!final.speeches) throw new Error('终局没有任何公开发言记录');
    if (errors.length) console.log('[e2e] browser errors:', errors);
    if (errors.length) throw new Error('浏览器控制台出现错误');
    console.log('[e2e] PASS');
  } catch (err) {
    runError = err;
    console.error('[e2e] FAIL', err);
    try { await page.screenshot({ path: `${OUT}-error.png`, fullPage: true }); } catch {}
    console.error(JSON.stringify(await snapshot(page)));
    console.error(errors);
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
  if (runError) process.exit(1);
}

main();
