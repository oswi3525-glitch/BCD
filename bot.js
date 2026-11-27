// bot.js - BND: nạp lệnh, tải LFM2, Discord events, DM, chống spam, HTTP API
import 'dotenv/config';
import { Client, Collection, GatewayIntentBits, Events } from 'discord.js';
import { config } from './utils/config.js';
import { pruneCooldowns } from './utils/index.js';
import { createRateLimiter } from './utils/rateLimit.js';
import { loadCommands, registerCommands } from './services/registerCommands.js';
import * as ai from './services/ai.js';
import * as music from './services/music.js';
import * as cache from './services/cache.js';
import * as metrics from './services/metrics.js';
import * as users from './services/userStore.js';
import * as httpApi from './services/httpApi.js';
import { registerFlow } from './commands/dangky.js';
import { loginFlow } from './commands/login.js';
import { checkinFlow } from './commands/diemanh.js';

if (!config.token) {
  console.error('❌ Thiếu DISCORD_TOKEN. Copy .env.example thành .env rồi điền token.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

const rateLimiter = createRateLimiter();

// Context dùng chung, tránh import vòng tròn giữa các lệnh
const ctx = {
  client,
  commands: new Collection(),
  cooldowns: new Collection(),
  auth: new Map(),
  ai,
  music,
};

function rateLimited(userId) {
  return rateLimiter.hit(`user:${userId}`, config.rateLimitMax, config.rateLimitWindowMs);
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ ${readyClient.user.tag} online | ${readyClient.guilds.cache.size} server`);
  readyClient.user.setActivity('/help · LFM2 350M', { type: 0 }).catch(() => {});

  users.init();
  music.initMusic(readyClient);
  cache.startAutoCleanup();
  httpApi.startHttpApi(ctx);

  const timer = setInterval(() => {
    pruneCooldowns(ctx.cooldowns);
    rateLimiter.prune();
  }, 60000);
  timer.unref();

  if (config.autoRegisterCommands) {
    try {
      const result = await registerCommands(ctx.commands);
      console.log(`[Commands] Đã đăng ký ${result.count} lệnh (${result.scope}).`);
    } catch (error) {
      console.error('[Commands] Đăng ký thất bại:', error?.message ?? error);
    }
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  const started = Date.now();
  try {
    if (interaction.isAutocomplete()) {
      await ctx.commands.get(interaction.commandName)?.autocomplete?.(interaction);
      return;
    }
    if (!interaction.isChatInputCommand()) return;

    const command = ctx.commands.get(interaction.commandName);
    if (!command) {
      await interaction.reply({ content: '❌ Lệnh này không tồn tại.', ephemeral: true });
      return;
    }

    const wait = rateLimited(interaction.user.id);
    if (wait) {
      await interaction.reply({ content: `⏳ Bạn gõ hơi nhanh, đợi ${wait}s rồi thử lại nhé.`, ephemeral: true });
      return;
    }

    await command.execute(interaction, ctx);
    metrics.record(interaction.commandName, Date.now() - started);
  } catch (error) {
    console.error(`[Interaction/${interaction.commandName}]`, error?.message ?? error);
    if (!interaction.isRepliable()) return;
    const content = '❌ Có lỗi xảy ra. BND đã ghi log, thử lại sau nhé.';
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content, ephemeral: true }).catch(() => {});
    } else {
      await interaction.reply({ content, ephemeral: true }).catch(() => {});
    }
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !client.user) return;
  const started = Date.now();

  const wait = rateLimited(message.author.id);
  if (wait) {
    await message.reply(`⏳ Bạn nhắn hơi nhanh, đợi ${wait}s nhé.`).catch(() => {});
    return;
  }

  // Tin nhắn riêng: lệnh text + chat tự nhiên với AI
  if (!message.guild) {
    const parts = message.content.trim().split(/\s+/).filter(Boolean);
    const name = (parts[0] ?? '').replace(/^[!/]/, '').toLowerCase();
    const args = parts.slice(1);
    try {
      if (name === 'dangky') {
        await registerFlow(ctx, message.author, message);
      } else if (name === 'login') {
        await loginFlow(ctx, message.author, args[0], args[1], message);
      } else if (name === 'diemanh') {
        await checkinFlow(ctx, message.author, args[0], message, false);
      } else if (name === 'help') {
        await message.reply('📋 Lệnh DM: `/dangky`, `/login <mã> <mk>`, `/diemanh <redeem>`. Câu khác BND sẽ chat cùng bạn.').catch(() => {});
      } else {
        await ctx.commands.get('chat')?.respond(ctx, message, message.content, message.author.id);
      }
      metrics.record(`dm:${name || 'chat'}`, Date.now() - started);
    } catch (error) {
      console.error(`[DM/${name}]`, error?.message ?? error);
      await message.reply('❌ BND đang bận, thử lại sau nhé.').catch(() => {});
    }
    return;
  }

  const mention = new RegExp(`<@!?${client.user.id}>`);
  if (!mention.test(message.content)) return;
  const prompt = message.content.replace(mention, '').trim();
  if (!prompt) {
    await message.reply('👋 BND đây! Hỏi mình bằng `/chat <nội dung>` hoặc tag rồi gõ câu hỏi nhé.').catch(() => {});
    return;
  }

  try {
    await ctx.commands.get('chat')?.respond(ctx, message, prompt, message.author.id);
    metrics.record('mention-chat', Date.now() - started);
  } catch (error) {
    console.error('[Chat] Lỗi nhắc trả lời:', error?.message ?? error);
    await message.reply('❌ BND đang bận, thử lại sau nhé.').catch(() => {});
  }
});

ctx.commands = await loadCommands();
console.log(`[Commands] Đã nạp ${ctx.commands.size} lệnh.`);

// Login trước để bot lên mạng nhanh; tự tải/load GGUF chạy nền (lần đầu có thể mất ~1 phút)
try {
  await client.login(config.token);
} catch (error) {
  console.error('[Discord] Đăng nhập thất bại:', error?.message ?? error);
  process.exit(1);
}

ctx.modelLoad = ai.loadModel()
  .then((ready) => {
    if (!ready) console.warn('[AI] Chưa có model LFM2; các lệnh khác vẫn dùng được.');
    else client.user?.setActivity('/help · LFM2 350M', { type: 0 }).catch(() => {});
  })
  .catch((error) => console.error('[AI] Tải model nền thất bại:', error?.message ?? error));

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[BND] Nhận ${signal}, đang tắt...`);
  music.shutdown();
  cache.stopAutoCleanup();
  httpApi.stopHttpApi();
  await ctx.modelLoad.catch(() => {});
  await ai.unloadModel();
  client.destroy();
}

process.on('SIGINT', () => shutdown('SIGINT').catch(() => {}));
process.on('SIGTERM', () => shutdown('SIGTERM').catch(() => {}));
