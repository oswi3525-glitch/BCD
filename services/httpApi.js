// services/httpApi.js - HTTP API nhỏ, mọi endpoint (trừ /health) cần API key
import http from 'node:http';
import { config } from '../utils/config.js';
import { validateApiKey } from './webhook.js';
import * as users from './userStore.js';
import * as events from './eventService.js';
import { sendAnnouncement } from './announce.js';
import * as metrics from './metrics.js';

let server = null;

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function hasKey(req) {
  const header = String(req.headers['x-api-key'] ?? '');
  const bearer = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  return validateApiKey(header || bearer);
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16384) throw new Error('Payload quá lớn (tối đa 16KB).');
  }
  return raw ? JSON.parse(raw) : {};
}

function createHandler(ctx) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

      if (url.pathname === '/health' && req.method === 'GET') {
        return json(res, 200, { ok: true, event: events.getEvent()?.name ?? null, users: users.count() });
      }

      if (!hasKey(req)) return json(res, 401, { error: 'API key không hợp lệ.' });

      if (req.method === 'GET' && url.pathname.startsWith('/user/')) {
        const code = decodeURIComponent(url.pathname.slice('/user/'.length));
        const user = users.findByCode(code);
        if (!user) return json(res, 404, { error: 'Không tìm thấy mã hiệu.' });
        return json(res, 200, users.publicView(user));
      }

      if (req.method === 'GET' && url.pathname === '/stats') {
        return json(res, 200, metrics.snapshot());
      }

      if (req.method === 'POST' && url.pathname === '/announce') {
        const body = await readBody(req);
        const event = events.getEvent();
        if (!event) return json(res, 400, { error: 'Chưa có sự kiện nào đang mở.' });
        const info = await sendAnnouncement(ctx, event, null, body.message ?? null);
        return json(res, 200, { ok: true, ...info, message: body.message ?? null });
      }

      if (req.method === 'POST' && url.pathname === '/event') {
        const body = await readBody(req);
        const action = String(body.action ?? 'start');
        if (action === 'end') {
          const ended = events.endEvent();
          return json(res, 200, { ok: true, ended: ended?.name ?? null });
        }
        const event = events.startEvent(body.name ?? 'Ngày đặc biệt', 'api', body.channelId ?? null);
        const info = await sendAnnouncement(ctx, event, null);
        return json(res, 200, { ok: true, redeemCode: event.redeemCode, ...info });
      }

      return json(res, 404, { error: 'Endpoint không tồn tại.' });
    } catch (error) {
      console.warn('[API] Lỗi xử lý:', error?.message ?? error);
      return json(res, 400, { error: error?.message ?? 'Yêu cầu không hợp lệ.' });
    }
  };
}

export function startHttpApi(ctx) {
  if (!config.httpEnabled) return false;
  if (!config.apiKey) {
    console.warn('[API] Thiếu API_KEY -> không khởi động HTTP API.');
    return false;
  }
  if (server) return true;

  server = http.createServer(createHandler(ctx));
  server.on('error', (error) => console.error('[API] Server lỗi:', error?.message ?? error));
  server.listen(config.httpPort, config.httpHost, () => {
    console.log(`[API] Đang nghe ${config.httpHost}:${config.httpPort} (cần API key).`);
  });
  return true;
}

export function stopHttpApi() {
  if (!server) return;
  server.close(() => { server = null; });
}
