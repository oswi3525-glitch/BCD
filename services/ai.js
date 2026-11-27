// services/ai.js - Chat qua llama-server prebuilt (/v1/chat/completions), hàng đợi tuần tự
import { config } from '../utils/config.js';
import { createQueue } from '../utils/lock.js';
import * as cache from './cache.js';
import * as metrics from './metrics.js';
import * as modelManager from './modelManager.js';
import * as llamaServer from './llamaServer.js';

const MAX_HISTORY = 4;
const MAX_USERS = 20;
const MAX_MESSAGE_CHARS = 600;

let ready = false;
const sessions = new Map();
const queue = createQueue();

/** Tải/khởi động server. Trả false để bot vẫn chạy các lệnh khác. */
export async function loadModel() {
  if (ready) return true;
  try {
    // LLAMA_HTTP_URL dùng cho test / server có sẵn: không cần file GGUF local
    const modelPath = config.llamaHttpUrl ? null : (await modelManager.ensureModel()).path;
    await llamaServer.ensureRunning(modelPath);
    ready = true;
    console.log(
      `[AI] llama-server ${llamaServer.baseUrl()} | ctx=${config.contextSize} | ` +
      `threads=${config.threads} | maxTokens=${config.maxTokens}`,
    );
    return true;
  } catch (error) {
    console.error('[AI] Không khởi động được llama-server:', error?.message ?? error);
    ready = false;
    return false;
  }
}

export function isReady() {
  return ready && llamaServer.isRunning();
}

export function isBusy() {
  return queue.busy;
}

function getSession(userId) {
  const key = String(userId || 'default');
  const cached = sessions.get(key);
  if (cached) {
    cached.usedAt = Date.now();
    return cached;
  }

  if (sessions.size >= MAX_USERS) {
    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [id, value] of sessions) {
      if (value.usedAt < oldestTime) {
        oldestKey = id;
        oldestTime = value.usedAt;
      }
    }
    if (oldestKey) sessions.delete(oldestKey);
  }

  const entry = { messages: [], usedAt: Date.now() };
  sessions.set(key, entry);
  return entry;
}

export function resetSession(userId) {
  return sessions.delete(String(userId || 'default'));
}

/** Mọi request đi qua hàng đợi: không chạy song song, tránh quá tải CPU/RAM. */
export async function ask(prompt, userId = 'default', options = {}) {
  const ttl = Number(options.cacheTTL ?? config.aiCacheTtl);
  const key = String(prompt);

  if (ttl > 0) {
    const cached = await cache.get('ai', key);
    if (cached.hit) {
      metrics.record('ai-cache');
      return cached.value;
    }
  }

  const started = Date.now();
  const answer = await queue.run(() => runPrompt(prompt, userId, options));
  metrics.record('ai', Date.now() - started);

  if (ttl > 0 && !/^(tôi|mình)?\s*không biết[.!]?$/i.test(answer.trim())) {
    await cache.set('ai', key, answer, ttl);
  }
  return answer;
}

async function runPrompt(prompt, userId, options) {
  if (!ready || !llamaServer.isRunning()) {
    throw new Error(`Model chưa sẵn sàng: ${llamaServer.getLastError() || 'llama-server chưa chạy.'}`);
  }

  const session = getSession(userId);
  const text = String(prompt).slice(0, 1500).trim();
  const messages = [
    { role: 'system', content: config.systemPrompt },
    ...session.messages,
    { role: 'user', content: text },
  ];

  const response = await fetch(`${llamaServer.baseUrl()}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.modelName,
      messages,
      max_tokens: Math.min(1024, Math.max(150, options.maxTokens ?? config.maxTokens)),
      temperature: options.temperature ?? 0.35,
      top_p: 0.85,
      // Dừng ngay khi model kết thúc ý: nhanh hơn và tránh lan man dù max_tokens lớn
      stop: ['\n\n'],
      stream: false,
    }),
    signal: AbortSignal.timeout(config.llamaRequestTimeout),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`llama-server HTTP ${response.status}: ${detail.slice(0, 200)}`);
  }

  const payload = await response.json();
  const raw = payload?.choices?.[0]?.message?.content ?? '';
  const clean = String(raw)
    .replace(/<think[\s\S]*?<\/think>/gi, '')
    .replace(/<\|im_start\|>[\s\S]*?<\|im_end\|>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim() || 'Mình đang bí từ, bạn hỏi lại nhé!';

  session.messages.push(
    { role: 'user', content: text.slice(0, MAX_MESSAGE_CHARS) },
    { role: 'assistant', content: clean.slice(0, MAX_MESSAGE_CHARS) },
  );
  const maxMessages = MAX_HISTORY * 2;
  if (session.messages.length > maxMessages) session.messages.splice(0, session.messages.length - maxMessages);

  return clean;
}

/** Dừng server con và xóa lịch sử khi bot tắt. */
export async function unloadModel() {
  sessions.clear();
  ready = false;
  await llamaServer.stop();
}
