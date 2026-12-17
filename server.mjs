#!/usr/bin/env node
/**
 * 雾隐镇 · 本地服务
 *
 * - 托管 public/ 下的静态页面（零构建、零依赖）
 * - 将浏览器的 /api/magpie/* 请求代理到本机 Magpie 网关（默认 127.0.0.1:3425）
 *
 * 这样浏览器只会访问同源地址，不受本地网关 CORS 策略影响，也不把网关地址暴露给页面脚本。
 */

import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomHub, RoomError } from './src/room-hub.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(ROOT, 'public');
const DEFAULT_GATEWAY = process.env.MAGPIE_GATEWAY_URL || 'http://127.0.0.1:3425';
const DEFAULT_MODEL = process.env.MAGPIE_DEFAULT_MODEL || 'auto/deepseek-v4.1-flash';
const VERSION = '2.3.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJson(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'BODY_TOO_LARGE', '请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object');
    }
    return parsed;
  } catch {
    throw new HttpError(400, 'BAD_JSON', '请求体必须是合法的 JSON 对象');
  }
}

function trimBase(url) {
  return String(url || DEFAULT_GATEWAY).replace(/\/+$/, '');
}

/** 每位成员可设置自己的 Magpie 地址。只允许本机/局域网的 http(s) 网关，避免成为公网 SSRF 跳板。 */
function gatewayOverride(raw, fallback) {
  if (!raw) return fallback;
  let u;
  try { u = new URL(String(raw).trim()); } catch { throw new HttpError(400, 'BAD_GATEWAY', 'Magpie 地址格式不正确，例如 http://127.0.0.1:3425'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'BAD_GATEWAY', 'Magpie 地址必须是 http:// 或 https://');
  if (u.username || u.password) throw new HttpError(400, 'BAD_GATEWAY', 'Magpie 地址里不要带账号密码');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const allowed = host === 'localhost' || host === '::1' || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^fe80:/i.test(host) || host.endsWith('.local');
  if (!allowed) throw new HttpError(400, 'BAD_GATEWAY', 'Magpie 地址只支持本机或局域网地址（如 127.0.0.1、192.168.x.x）');
  const pathname = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
  return `${u.protocol}//${u.host}${pathname}`;
}

async function gatewayFetch(gatewayUrl, pathname, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  try {
    const headers = { Accept: 'application/json' };
    if (options.body) headers['Content-Type'] = 'application/json; charset=utf-8';
    if (process.env.MAGPIE_API_KEY) headers.Authorization = `Bearer ${process.env.MAGPIE_API_KEY}`;
    return await fetch(`${gatewayUrl}${pathname}`, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeModels(payload) {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  return rows
    .filter((m) => m && typeof m.id === 'string')
    .map((m) => ({
      id: m.id,
      display_name: typeof m.display_name === 'string' ? m.display_name.replace(/Â·/g, '·') : m.id,
      context_length: m.context_length ?? m.context_window ?? null,
      reasoning: Array.isArray(m.reasoning_levels) ? m.reasoning_levels : [],
      owned_by: m.owned_by ?? null,
    }));
}

function pickRecommended(models) {
  const exact = models.find((m) => m.id === DEFAULT_MODEL);
  if (exact) return exact.id;
  const cheap = models.find((m) => /deepseek-v4\.1-flash/i.test(m.id) && !/free/i.test(m.id));
  return cheap?.id ?? models[0]?.id ?? null;
}

export async function readGatewayStatus(gatewayUrl = trimBase(DEFAULT_GATEWAY)) {
  const started = Date.now();
  try {
    const [rootRes, modelsRes] = await Promise.all([
      gatewayFetch(gatewayUrl, '/', { timeoutMs: 2500 }),
      gatewayFetch(gatewayUrl, '/v1/models', { timeoutMs: 4000 }),
    ]);
    if (!rootRes.ok) throw new Error(`gateway root HTTP ${rootRes.status}`);
    if (!modelsRes.ok) throw new Error(`gateway models HTTP ${modelsRes.status}`);
    const [root, modelsPayload] = await Promise.all([rootRes.json(), modelsRes.json()]);
    const models = normalizeModels(modelsPayload);
    return {
      online: true,
      gatewayUrl,
      gateway: { name: root.name ?? 'magpie', version: root.version ?? null, pid: root.pid ?? null },
      models,
      modelCount: models.length,
      recommended: pickRecommended(models),
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      online: false,
      gatewayUrl,
      error: error?.name === 'AbortError' ? '连接 Magpie 超时' : String(error?.message || error),
      models: [],
      modelCount: 0,
      recommended: null,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  }
}

function cleanChatBody(body) {
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (!model || model.length > 200) throw new HttpError(400, 'MODEL_REQUIRED', '请选择一个 Magpie 模型');
  if (!Array.isArray(body.messages) || body.messages.length === 0) throw new HttpError(400, 'MESSAGES_REQUIRED', 'messages 不能为空');
  if (body.messages.length > 40) throw new HttpError(400, 'TOO_MANY_MESSAGES', 'messages 数量过多');
  let total = 0;
  const messages = body.messages.map((m) => {
    if (!m || !['system', 'user', 'assistant'].includes(m.role)) throw new HttpError(400, 'BAD_MESSAGE', '消息 role 必须是 system/user/assistant');
    if (typeof m.content !== 'string' || !m.content.trim()) throw new HttpError(400, 'BAD_MESSAGE', '消息 content 必须是非空字符串');
    total += m.content.length;
    return { role: m.role, content: m.content };
  });
  if (total > 240_000) throw new HttpError(413, 'CONTEXT_TOO_LARGE', '对话上下文过大');

  const temperature = Number.isFinite(Number(body.temperature)) ? Math.max(0, Math.min(2, Number(body.temperature))) : 0.8;
  const maxTokens = Number.isFinite(Number(body.max_tokens)) ? Math.max(16, Math.min(4096, Math.floor(Number(body.max_tokens)))) : 400;
  const payload = { model, messages, temperature, max_tokens: maxTokens, stream: false };
  if (body.response_format?.type === 'json_object') payload.response_format = { type: 'json_object' };
  if (typeof body.reasoning_effort === 'string' && ['low', 'medium', 'high', 'none'].includes(body.reasoning_effort)) {
    payload.reasoning_effort = body.reasoning_effort;
  }
  return payload;
}

async function proxyChat(req, res, gatewayUrl) {
  const body = await readJson(req);
  const effectiveGateway = gatewayOverride(body.gateway, gatewayUrl);
  const payload = cleanChatBody(body);
  let upstream;
  try {
    upstream = await gatewayFetch(effectiveGateway, '/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: Number(process.env.MAGPIE_CHAT_TIMEOUT_MS || 120_000),
    });
  } catch (error) {
    return sendJson(res, 502, {
      ok: false,
      error: { code: 'MAGPIE_UNREACHABLE', message: '本地 Magpie 网关没有响应，请确认 Magpie 正在运行。', detail: String(error?.message || error) },
    });
  }
  const text = await upstream.text();
  if (!upstream.ok) {
    return sendJson(res, 502, {
      ok: false,
      error: { code: 'MAGPIE_ERROR', message: `Magpie 返回了 ${upstream.status}`, detail: text.slice(0, 1200) },
    });
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return sendJson(res, 502, { ok: false, error: { code: 'MAGPIE_BAD_RESPONSE', message: 'Magpie 返回了无法解析的内容' } });
  }
  const message = data?.choices?.[0]?.message ?? {};
  return sendJson(res, 200, {
    ok: true,
    id: data.id ?? null,
    model: data.model ?? payload.model,
    content: typeof message.content === 'string' ? message.content : '',
    reasoning: typeof message.reasoning_content === 'string' ? message.reasoning_content : '',
    finish_reason: data?.choices?.[0]?.finish_reason ?? null,
    usage: data.usage ?? null,
  });
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '只支持 GET');
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'BAD_PATH', '路径编码错误');
  }
  if (rel === '/' || rel === '/index.html') rel = '/multi.html';
  const filePath = path.resolve(PUBLIC_DIR, `.${rel}`);
  const inside = filePath === PUBLIC_DIR || filePath.startsWith(PUBLIC_DIR + path.sep);
  if (!inside) throw new HttpError(403, 'FORBIDDEN', '禁止访问该路径');
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    throw new HttpError(404, 'NOT_FOUND', '页面不存在');
  }
  if (!stat.isFile()) throw new HttpError(404, 'NOT_FOUND', '页面不存在');
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const cache = ext === '.html' || ext === '.js' || ext === '.css' ? 'no-store' : 'public, max-age=3600';
  const headers = {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  if (ext === '.html') {
    const connect = path.basename(filePath) === 'multi.html' ? "'self' http: https:" : "'self'";
    headers['Content-Security-Policy'] = `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src ${connect}; font-src 'self' data:; base-uri 'none'; object-src 'none'`;
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const bytes = await fs.readFile(filePath);
  return res.end(bytes);
}

export function createServer(options = {}) {
  const gatewayUrl = trimBase(options.gatewayUrl || DEFAULT_GATEWAY);
  const hub = options.roomHub || new RoomHub(options.hubOptions || {});
  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://127.0.0.1');
    } catch {
      return sendJson(res, 400, { ok: false, error: { code: 'BAD_URL', message: '无效的 URL' } });
    }
    const pathname = url.pathname;
    try {
      if (pathname === '/api/rooms' || pathname.startsWith('/api/rooms/')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          return res.end();
        }
        try {
          if (pathname === '/api/rooms' && req.method === 'POST') {
            const body = await readJson(req);
            return sendJson(res, 200, hub.createRoom(body));
          }
          if (pathname === '/api/rooms/preview' && req.method === 'GET') {
            return sendJson(res, 200, hub.preview(url.searchParams.get('code') || ''));
          }
          if (pathname === '/api/rooms/join' && req.method === 'POST') {
            const body = await readJson(req);
            return sendJson(res, 200, hub.joinRoom(body.code, body.nickname));
          }
          if (pathname === '/api/rooms/state' && req.method === 'GET') {
            const view = hub.state(url.searchParams.get('code') || '', url.searchParams.get('memberId') || '', url.searchParams.get('token') || '');
            return sendJson(res, 200, view);
          }
          if (pathname === '/api/rooms/command' && req.method === 'POST') {
            const body = await readJson(req);
            return sendJson(res, 200, hub.command(body.code, body.memberId, body.memberToken, body.type, body.payload || {}));
          }
          throw new RoomError('NOT_FOUND', '房间接口不存在', 404);
        } catch (error) {
          if (error instanceof RoomError) {
            return sendJson(res, error.status, { ok: false, error: { code: error.code, message: error.message } });
          }
          throw error;
        }
      }
      if (pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'mistveil-werewolf', version: VERSION });
      }
      if (pathname === '/api/magpie/status') {
        if (req.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '只支持 GET');
        const status = await readGatewayStatus(gatewayOverride(url.searchParams.get('gateway'), gatewayUrl));
        return sendJson(res, 200, status);
      }
      if (pathname === '/api/magpie/chat') {
        if (req.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
        return await proxyChat(req, res, gatewayUrl);
      }
      if (pathname.startsWith('/api/')) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
      return await serveStatic(req, res, pathname);
    } catch (error) {
      if (res.headersSent) return res.end();
      if (error instanceof HttpError) {
        return sendJson(res, error.status, { ok: false, error: { code: error.code, message: error.message } });
      }
      console.error('[mistveil] unhandled', error);
      return sendJson(res, 500, { ok: false, error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } });
    }
  });
  server.roomHub = hub;
  return server;
}

export async function startServer(options = {}) {
  const port = options.port ?? Number(process.env.PORT || 4318);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const server = createServer(options);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  return { server, port: actualPort, url: `http://${host}:${actualPort}` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer()
    .then(({ url }) => {
      console.log('');
      console.log('  ┌─────────────────────────────────────────────┐');
      console.log('  │             雾 隐 镇 · MISTVEIL               │');
      console.log('  │    九人狼人杀 · 本地 Magpie AI 入席           │');
      console.log('  └─────────────────────────────────────────────┘');
      console.log(`  游戏地址：${url}`);
      console.log(`  Magpie 网关：${trimBase(DEFAULT_GATEWAY)}`);
      console.log('  按 Ctrl+C 结束。');
      console.log('');
    })
    .catch((error) => {
      console.error('启动失败：', error);
      process.exit(1);
    });
}
