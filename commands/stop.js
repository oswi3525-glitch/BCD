// commands/stop.js - Dừng nhạc và xóa hàng đợi
import { SlashCommandBuilder } from 'discord.js';
import { stop } from '../services/music.js';
import { requireAdmin } from '../services/admin.js';
import { errorEmbed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder().setName('stop').setDescription('Dừng nhạc và xóa hàng đợi'),
  async execute(interaction) {
    if (!await requireAdmin(interaction)) return;
    try {
      stop(interaction.guildId);
      await interaction.reply('⏹️ Đã dừng nhạc và xóa hàng đợi.');
    } catch (error) {
      await interaction.reply({ embeds: [errorEmbed(error?.message ?? error)], ephemeral: true });
    }
  },
};
