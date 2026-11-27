// commands/event.js - /event (admin): mở/đóng sự kiện lễ và gửi thông báo redeem
import { SlashCommandBuilder } from 'discord.js';
import { requireAdmin } from '../services/admin.js';
import * as events from '../services/eventService.js';
import { sendAnnouncement } from '../services/announce.js';
import { checkCooldown, embed, errorEmbed } from '../utils/index.js';
import { COLORS } from '../utils/config.js';

export default {
  data: new SlashCommandBuilder()
    .setName('event')
    .setDescription('[ADMIN] Mở hoặc đóng sự kiện lễ, gửi mã redeem')
    .addStringOption((option) => option
      .setName('action')
      .setDescription('Hành động')
      .setRequired(true)
      .addChoices(
        { name: 'Mở sự kiện', value: 'start' },
        { name: 'Đóng sự kiện', value: 'end' },
        { name: 'Xem trạng thái', value: 'status' },
      ))
    .addStringOption((option) => option
      .setName('name')
      .setDescription('Tên lễ (dùng khi mở sự kiện)')
      .addChoices(
        { name: 'Giáng sinh', value: 'Giáng sinh' },
        { name: 'Tết Dương lịch', value: 'Tết Dương lịch' },
        { name: 'Tết Âm lịch', value: 'Tết Âm lịch' },
      )),

  async execute(interaction, ctx) {
    if (!await requireAdmin(interaction)) return;
    const action = interaction.options.getString('action', true);

    if (action === 'status') {
      const event = events.getEvent();
      await interaction.reply({
        embeds: [embed({
          title: '🎊 Trạng thái sự kiện',
          description: event
            ? `${event.name} · mã \`${event.redeemCode}\` · mở lúc ${event.startedAt}`
            : 'Hiện không có sự kiện nào đang mở.',
          color: COLORS.warning,
        })],
        ephemeral: true,
      });
      return;
    }

    const wait = checkCooldown(ctx.cooldowns, `event:${interaction.user.id}`, 30);
    if (wait) {
      await interaction.reply({ content: `⏳ Đợi ${wait}s nữa mới đổi sự kiện.`, ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      if (action === 'end') {
        const ended = events.endEvent();
        await interaction.editReply(`✅ Đã đóng sự kiện ${ended?.name ?? '(không có)'}.`);
        return;
      }

      const event = events.startEvent(
        interaction.options.getString('name') ?? 'Ngày đặc biệt',
        interaction.user.id,
        interaction.channelId,
      );
      const info = await sendAnnouncement(ctx, event, interaction.channel);
      await interaction.editReply(
        `✅ Đã mở **${event.name}**. Redeem: \`${event.redeemCode}\`\n` +
        `Webhook: ${info.sentWebhook ? 'đã gửi' : 'không cấu hình'} · Kênh: ${info.sentChannel ? 'đã gửi' : 'không gửi được'}`,
      );
    } catch (error) {
      await interaction.editReply({ embeds: [errorEmbed(error?.message ?? error)] });
    }
  },
};
