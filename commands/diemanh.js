// commands/diemanh.js - Điểm danh dịp lễ: chỉ nhận mã redeem trong tin nhắn RIÊNG
import { SlashCommandBuilder } from 'discord.js';
import * as users from '../services/userStore.js';
import * as events from '../services/eventService.js';

export async function checkinFlow(ctx, user, redeemCode, target, inGuild = false) {
  if (inGuild) {
    await target.reply('📩 Mã redeem phải lấy riêng! Nhắn riêng cho BND: `/diemanh <mã>`.').catch(() => {});
    return;
  }

  const event = events.getEvent();
  if (!event) {
    await target.reply('⏰ Hiện chưa có sự kiện nào. Chờ admin mở lễ nhé.').catch(() => {});
    return;
  }
  if (!events.isValidRedeem(redeemCode)) {
    await target.reply('❌ Mã redeem không đúng hoặc đã hết hạn.').catch(() => {});
    return;
  }

  const code = ctx.auth.get(user.id);
  let record = code ? users.findByCode(code) : users.findByDiscord(user.id);
  if (!record) {
    await target.reply('⚠️ Bạn chưa có mã hiệu. Dùng `/dangky` trước nhé.').catch(() => {});
    return;
  }
  if (events.alreadyChecked(record, event)) {
    await target.reply('🙂 Bạn đã điểm danh sự kiện này rồi. Hẹn dịp khác nha!').catch(() => {});
    return;
  }

  try {
    const gift = await events.drawForUser(record, event);
    await target.reply(
      `🎉 **${event.name}** — điểm danh thành công!\n${gift.message}\n` +
      `Mã hiệu của bạn: \`${record.code}\` (đã lưu kết quả quay).`,
    ).catch(() => {});
  } catch (error) {
    await target.reply(`❌ Quay quà thất bại: ${error?.message ?? error}`).catch(() => {});
  }
}

export default {
  data: new SlashCommandBuilder()
    .setName('diemanh')
    .setDescription('Điểm danh nhận quà (chỉ dùng trong tin nhắn riêng)')
    .addStringOption((option) => option.setName('redeem').setDescription('Mã redeem nhận được khi có sự kiện').setRequired(true)),
  async execute(interaction, ctx) {
    await checkinFlow(ctx, interaction.user, interaction.options.getString('redeem', true), interaction, Boolean(interaction.guild));
  },
};
