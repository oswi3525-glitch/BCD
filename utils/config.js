// utils/config.js - Cấu hình tập trung, mặc định an toàn cho 2GB RAM
import path from 'node:path';

const intEnv = (name, fallback, min = 0) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min ? Math.floor(value) : fallback;
};

const floatEnv = (name, fallback, min = 0) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min ? value : fallback;
};

const boolEnv = (name, fallback = false) => {
  const value = process.env[name];
  if (value == null || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(value);
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const DEFAULT_SYSTEM_PROMPT =
  'Bạn là BND, thành viên vui tính nhóm game. Trả lời ngắn gọn <30 từ. Không biết thì nói không biết.';

export const config = {
  token: process.env.DISCORD_TOKEN ?? '',
  clientId: process.env.DISCORD_CLIENT_ID ?? '',
  guildId: process.env.DISCORD_GUILD_ID ?? '',
  autoRegisterCommands: boolEnv('AUTO_REGISTER_COMMANDS'),
  adminIds: (process.env.ADMIN_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean),

  // Qwen2.5-0.5B-Instruct hỗ trợ tiếng Việt tốt hơn LFM2-350M (vốn không có tiếng Việt)
  modelPath: path.resolve(process.env.MODEL_PATH || './models/qwen2.5-0.5b-instruct-q4_k_m.gguf'),
  modelAutoDownload: boolEnv('MODEL_AUTO_DOWNLOAD', true),
  modelDownloadUrl: process.env.MODEL_DOWNLOAD_URL
    || 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
  modelName: process.env.MODEL_NAME || 'qwen2.5-0.5b-instruct',
  modelMinBytes: intEnv('MODEL_MIN_BYTES', 100 * 1024 * 1024, 1024),

  // llama-server prebuilt (không biên dịch llama.cpp)
  llamaPort: clamp(intEnv('LLAMA_PORT', 8080, 1), 1, 65535),
  llamaHttpUrl: process.env.LLAMA_HTTP_URL || '',
  llamaServerBin: path.resolve(process.env.LLAMA_SERVER_BIN || './bin/llama-server'),
  llamaAutoDownload: boolEnv('LLAMA_AUTO_DOWNLOAD', true),
  llamaStartupTimeout: intEnv('LLAMA_STARTUP_TIMEOUT', 120000, 1000),
  llamaRequestTimeout: intEnv('LLAMA_REQUEST_TIMEOUT', 60000, 1000),

  contextSize: intEnv('AI_CONTEXT_SIZE', 2048, 256),
  maxSessions: intEnv('AI_MAX_SESSIONS', 1, 1),
  threads: intEnv('AI_MAX_THREADS', 2, 1),
  kvCacheQ8: boolEnv('AI_KV_CACHE_Q8'),
  // Độ dài text của model: cho phép 150 - 1024 token
  maxTokens: clamp(intEnv('AI_MAX_TOKENS', 512, 150), 150, 1024),
  systemPrompt: process.env.AI_SYSTEM_PROMPT || DEFAULT_SYSTEM_PROMPT,
  aiCacheTtl: intEnv('AI_CACHE_TTL', 600000),

  // Webhook + HTTP API có API key
  apiKey: process.env.API_KEY ?? '',
  webhookUrl: process.env.WEBHOOK_URL ?? '',
  httpEnabled: boolEnv('ENABLE_HTTP_API'),
  httpPort: clamp(intEnv('HTTP_PORT', 3000, 1), 1, 65535),
  httpHost: process.env.HTTP_HOST || '0.0.0.0',
  userDataFile: path.resolve(process.env.USER_DATA_FILE || './data/users.json'),

  // Chống spam: tối đa N request / cửa sổ Ms cho mỗi user
  rateLimitMax: intEnv('RATE_LIMIT_MAX', 12, 1),
  rateLimitWindowMs: intEnv('RATE_LIMIT_WINDOW_MS', 60000, 1000),

  alphaKey: process.env.ALPHA_VANTAGE_KEY ?? '',
  newsKey: process.env.NEWS_API_KEY ?? '',

  cacheDir: process.env.CACHE_DIR || '/tmp/bnd-cache',
  cacheCleanupInterval: intEnv('CACHE_CLEANUP_INTERVAL', 600000, 10000),
  cacheMaxFiles: intEnv('CACHE_MAX_FILES', 500, 1),
  cacheMaxBytes: intEnv('CACHE_MAX_BYTES', 52428800, 1024),

  musicTmpDir: process.env.MUSIC_TMP_DIR || '/tmp/bnd-music',
  musicIdleTimeout: intEnv('MUSIC_IDLE_TIMEOUT', 300000, 1000),
  musicQueueLimit: intEnv('MUSIC_QUEUE_LIMIT', 30, 1),

  // Quà dịp lễ (xác suất %) và số lần quay chắc trúng (pity)
  giftRates: {
    card10k: floatEnv('GIFT_RATE_CARD_10K', 10),
    bank10k: floatEnv('GIFT_RATE_BANK_10K', 10),
    nap10k: floatEnv('GIFT_RATE_NAP_10K', 10),
    garena50k: floatEnv('GIFT_RATE_GARENA_50K', 0.6),
  },
  pity10k: intEnv('GIFT_PITY_10K', 5, 1),
  pity50k: intEnv('GIFT_PITY_50K', 10, 1),
};

export const COLORS = {
  info: 0x5865f2,
  success: 0x57f287,
  warning: 0xfee75c,
  error: 0xed4245,
  game: 0xeb459e,
};
