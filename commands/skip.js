// commands/skip.js - Bỏ qua bài hiện tại
import { SlashCommandBuilder } from 'discord.js';
import { skip } from '../services/music.js';
import { requireAdmin } from '../services/admin.js';
import { errorEmbed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder().setName('skip').setDescription('Bỏ qua bài đang phát'),
  async execute(interaction) {
    if (!await requireAdmin(interaction)) return;
    try {
      const previous = skip(interaction.guildId);
      await interaction.reply(`⏭️ Đã bỏ qua${previous?.title ? `: ${previous.title}` : ''}.`);
    } catch (error) {
      await interaction.reply({ embeds: [errorEmbed(error?.message ?? error)], ephemeral: true });
    }
  },
};
