import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../server.mjs';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

async function mockGateway(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('utf8');
    const out = handler(req.url, req.method, body, req);
    res.writeHead(out.status ?? 200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body));
  });
  const port = await listen(server);
  return { server, url: `http://127.0.0.1:${port}` };
}

test('静态页面、健康检查与安全头', async () => {
  const app = await startServer({ port: 0 });
  try {
    const health = await (await fetch(`${app.url}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'mistveil-werewolf');
    const page = await fetch(`${app.url}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /雾隐镇/);
    assert.ok(page.headers.get('content-security-policy'));
    const css = await fetch(`${app.url}/css/app.css`);
    assert.equal(css.status, 200);
    const missing = await fetch(`${app.url}/not-there`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((r) => app.server.close(r));
  }
});

test('status 把本地 Magpie 的模型整理给页面；网关离线时返回 online:false', async () => {
  const gw = await mockGateway((url) => {
    if (url === '/') return { body: { name: 'magpie', version: '0.1.test', pid: 42 } };
    if (url === '/v1/models') return { body: { data: [{ id: 'auto/deepseek-v4.1-flash', display_name: 'DeepSeek V4.1 Flash', context_length: 1000000, reasoning_levels: ['low','high'] }, { id: 'x/y' }] } };
    return { status: 404, body: {} };
  });
  const app = await startServer({ port: 0, gatewayUrl: gw.url });
  try {
    const s = await (await fetch(`${app.url}/api/magpie/status`)).json();
    assert.equal(s.online, true);
    assert.equal(s.gateway.version, '0.1.test');
    assert.equal(s.modelCount, 2);
    assert.equal(s.recommended, 'auto/deepseek-v4.1-flash');
    assert.equal(s.models[0].display_name, 'DeepSeek V4.1 Flash');
  } finally {
    await new Promise((r) => app.server.close(r));
    await new Promise((r) => gw.server.close(r));
  }

  const dead = await startServer({ port: 0, gatewayUrl: 'http://127.0.0.1:1' });
  try {
    const s = await (await fetch(`${dead.url}/api/magpie/status`)).json();
    assert.equal(s.online, false);
    assert.equal(s.modelCount, 0);
    assert.equal(s.recommended, null);
  } finally {
    await new Promise((r) => dead.server.close(r));
  }
});

test('chat 代理：转发受控字段并返回统一内容结构', async () => {
  let seen = null;
  const gw = await mockGateway((url, method, body) => {
    seen = JSON.parse(body);
    return { body: { id: 'chatcmpl-1', model: seen.model, choices: [{ message: { role: 'assistant', content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { total_tokens: 12 } } };
  });
  const app = await startServer({ port: 0, gatewayUrl: gw.url });
  try {
    const res = await fetch(`${app.url}/api/magpie/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'auto/deepseek-v4.1-flash',
        messages: [{ role: 'system', content: '系统' }, { role: 'user', content: '你好' }],
        temperature: 2.7,
        max_tokens: 99999,
        response_format: { type: 'json_object' },
        evil: '不能透传',
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.content, '{"ok":true}');
    assert.equal(seen.model, 'auto/deepseek-v4.1-flash');
    assert.equal(seen.temperature, 2);
    assert.equal(seen.max_tokens, 4096);
    assert.deepEqual(seen.response_format, { type: 'json_object' });
    assert.equal(seen.evil, undefined);
    assert.equal(seen.stream, false);
  } finally {
    await new Promise((r) => app.server.close(r));
    await new Promise((r) => gw.server.close(r));
  }
});

test('chat 参数校验与网关错误映射', async () => {
  const gw = await mockGateway(() => ({ status: 500, body: { error: 'boom' } }));
  const app = await startServer({ port: 0, gatewayUrl: gw.url });
  try {
    const bad = await fetch(`${app.url}/api/magpie/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: '', messages: [] }) });
    assert.equal(bad.status, 400);
    const error = await fetch(`${app.url}/api/magpie/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }) });
    assert.equal(error.status, 502);
    const body = await error.json();
    assert.equal(body.error.code, 'MAGPIE_ERROR');
    assert.equal((await fetch(`${app.url}/api/magpie/chat`)).status, 405);
    const badJson = await fetch(`${app.url}/api/magpie/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal(badJson.status, 400);
  } finally {
    await new Promise((r) => app.server.close(r));
    await new Promise((r) => gw.server.close(r));
  }
});
