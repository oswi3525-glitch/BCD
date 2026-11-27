// services/ai.js - Tải LFM2-350M GGUF trực tiếp, chat tuần tự để không vượt 2GB RAM
import path from 'node:path';
import { config } from '../utils/config.js';
import { createQueue } from '../utils/lock.js';
import * as cache from './cache.js';
import * as metrics from './metrics.js';
import * as modelManager from './modelManager.js';

let llama = null;
let model = null;
let context = null;
let ready = false;
let ChatSession = null;
let chatWrapper = null;
let architecture = '';

const sessions = new Map();
const queue = createQueue();

/** Tải model một lần. Trả false để bot vẫn chạy các lệnh không cần AI. */
export async function loadModel() {
  if (ready) return true;

  try {
    // Tự tải GGUF nếu file chưa có (stream xuống đĩa, không buffer vào RAM)
    const { path: modelPath } = await modelManager.ensureModel();

    const lib = await import('node-llama-cpp');
    const {
      getLlama,
      LlamaChatSession,
      LlamaLogLevel,
      resolveChatWrapper,
      JinjaTemplateChatWrapper,
      ChatMLChatWrapper,
      readGgufFileInfo,
      GgmlType,
    } = lib;

    const info = await readGgufFileInfo(modelPath);
    architecture = String(info?.metadata?.general?.architecture ?? '');

    llama = await getLlama({
      gpu: false,
      logLevel: LlamaLogLevel.error,
      maxThreads: config.threads,
    });
    model = await llama.loadModel({
      modelPath,
      gpuLayers: 0,
      useMmap: true,
    });

    // node-llama-cpp tự nhận diện LFM2 từ GGUF (chat template/<|im_start|>).
    // Fallback: dùng template trong file, rồi đến ChatML (LFM2 dùng token im_start).
    try {
      const resolved = resolveChatWrapper(model, { warningLogs: false });
      const name = String(resolved?.wrapperName ?? '');
      // General/Empty không dùng được system prompt -> ưu tiên template của LFM2
      if (resolved && name !== 'General' && name !== 'Empty') chatWrapper = resolved;
    } catch (error) {
      console.warn('[AI] resolveChatWrapper thất bại, dùng fallback:', error?.message ?? error);
    }
    if (!chatWrapper) {
      const template = info?.metadata?.tokenizer?.chat_template;
      chatWrapper = template
        ? new JinjaTemplateChatWrapper({ template, reasoning: false })
        : new ChatMLChatWrapper();
    }

    const options = {
      contextSize: config.contextSize,
      sequences: config.maxSessions,
      batchSize: 512,
      threads: config.threads,
    };
    if (config.kvCacheQ8) {
      options.flashAttention = true;
      options.experimentalKvCacheKeyType = GgmlType.Q8_0;
      options.experimentalKvCacheValueType = GgmlType.Q8_0;
    }
    context = await model.createContext(options);

    ChatSession = LlamaChatSession;
    ready = true;

    console.log(
      `[AI] Đã tải ${path.basename(modelPath)} | arch=${architecture || 'unknown'} | ` +
      `wrapper=${chatWrapper.wrapperName ?? 'auto'} | ctx=${context.contextSize} | ` +
      `seq=${config.maxSessions} | threads=${config.threads} | ` +
      `KV=${config.kvCacheQ8 ? 'Q8_0' : 'F16'} | RSS(context)≈${Math.round(context.memoryUsage.ram / 1048576)}MB`,
    );
    return true;
  } catch (error) {
    console.error('[AI] Không tải được model:', error?.message ?? error);
    ready = false;
    return false;
  }
}

export function isReady() {
  return ready;
}

export function isBusy() {
  return queue.busy;
}

/** Lấy hoặc tạo session của một user; đuổi session cũ nhất khi hết sequence. */
function getSession(userId) {
  const key = String(userId || 'default');
  const cached = sessions.get(key);
  if (cached) {
    cached.usedAt = Date.now();
    return cached.session;
  }

  if (context.sequencesLeft <= 0) {
    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [id, value] of sessions) {
      if (value.usedAt < oldestTime) {
        oldestKey = id;
        oldestTime = value.usedAt;
      }
    }
    if (oldestKey) {
      sessions.get(oldestKey).session.dispose();
      sessions.delete(oldestKey);
    }
  }

  const session = new ChatSession({
    contextSequence: context.getSequence(),
    chatWrapper,
    systemPrompt: config.systemPrompt,
    autoDisposeSequence: true,
  });
  sessions.set(key, { session, usedAt: Date.now() });
  return session;
}

export function resetSession(userId) {
  const key = String(userId || 'default');
  const cached = sessions.get(key);
  if (!cached) return false;
  cached.session.dispose();
  sessions.delete(key);
  return true;
}

/** Đặt câu hỏi cho model. Mọi request đi qua hàng đợi: không chạy đồng thời. */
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
  if (!ready || !context) {
    throw new Error(`Model LFM2 chưa sẵn sàng. Kiểm tra file ${config.modelPath}.`);
  }

  const session = getSession(userId);
  // Prompt ngắn -> prompt eval nhanh hơn; vẫn đủ cho câu hỏi + thông tin cá nhân
  const text = String(prompt).slice(0, 1500).trim();
  const answer = await session.prompt(text, {
    maxTokens: options.maxTokens ?? config.maxTokens,
    temperature: options.temperature ?? 0.45,
    topP: 0.9,
    topK: 40,
    trimWhitespaceSuffix: true,
    // Dừng sớm khi model kết thúc ý: không phải lúc nào cũng sinh đủ 512 token
    customStopTriggers: ['\n\n'],
  });

  // LFM2 có thể phát ra cặp <think>; bỏ phần suy nghĩ cho gọn.
  const clean = String(answer ?? '')
    .replace(/<think[\s\S]*?<\/think>/gi, '')
    .replace(/<\|im_start\|>[\s\S]*?<\|im_end\|>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return clean || 'Mình đang bí từ, bạn hỏi lại nhé!';
}

export async function unloadModel() {
  try {
    for (const { session } of sessions.values()) session.dispose();
    sessions.clear();
    if (context) await context.dispose();
    if (model) await model.dispose();
    if (llama) await llama.dispose();
  } catch (error) {
    console.error('[AI] Lỗi giải phóng model:', error?.message ?? error);
  } finally {
    ready = false;
  }
}
