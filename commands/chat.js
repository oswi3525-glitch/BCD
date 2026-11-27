// commands/chat.js - /chat và tag bot: cooldown 10s/user, AI xử lý tuần tự
import { SlashCommandBuilder } from 'discord.js';
import * as ai from '../services/ai.js';
import * as users from '../services/userStore.js';
import { checkCooldown, splitMessage } from '../utils/index.js';
import { config } from '../utils/config.js';

export default {
  data: new SlashCommandBuilder()
    .setName('chat')
    .setDescription('Trò chuyện với BND')
    .addStringOption((option) => option
      .setName('content')
      .setDescription('Nội dung bạn muốn hỏi')
      .setRequired(true)),

  async execute(interaction, ctx) {
    const content = interaction.options.getString('content', true);
    await this.respond(ctx, interaction, content, interaction.user.id);
  },

  /** Dùng chung cho slash command và tin nhắn tag bot. */
  async respond(ctx, source, prompt, userId) {
    const isInteraction = typeof source.deferReply === 'function';
    const wait = checkCooldown(ctx.cooldowns, `chat:${userId}`, 10);
    if (wait) {
      await source.reply(`⏳ Nghỉ ${wait}s rồi hỏi BND tiếp nhé.`).catch(() => {});
      return;
    }
    if (ai.isBusy()) {
      await source.reply('⏳ BND đang trả lời người khác, thử lại sau chút nhé.').catch(() => {});
      return;
    }
    if (!ai.isReady()) {
      await source.reply(`❌ Model chưa sẵn sàng. Kiểm tra file \`${config.modelPath}\`.`).catch(() => {});
      return;
    }

    if (isInteraction) await source.deferReply().catch(() => {});
    try {
      // Nếu đã đăng ký/đăng nhập, đưa thông tin cá nhân để BND chat như người quen
      const code = ctx.auth?.get(userId);
      const profile = code ? users.findByCode(code) : users.findByDiscord(userId);
      const question = String(prompt).trim();
      const fullPrompt = profile
        ? `Bạn đang trò chuyện với ${profile.username} (mã hiệu ${profile.code}), ` +
          `đã quay ${profile.spins ?? 0} lần. Hãy nói chuyện tự nhiên như một người bạn. Câu hỏi: ${question}`
        : question;
      const answer = await ai.ask(fullPrompt, userId);
      const chunks = splitMessage(answer);
      for (let index = 0; index < chunks.length; index++) {
        if (isInteraction) {
          if (index === 0) {
            if (source.deferred) await source.editReply(chunks[index]);
            else await source.reply(chunks[index]);
          } else {
            await source.followUp(chunks[index]);
          }
        } else {
          await source.reply(chunks[index]);
        }
      }
    } catch (error) {
      const message = `❌ BND chưa trả lời được: ${error?.message ?? error}`;
      if (isInteraction) {
        if (source.deferred) await source.editReply(message).catch(() => {});
        else await source.reply(message).catch(() => {});
      } else {
        await source.reply(message).catch(() => {});
      }
    }
  },
};
