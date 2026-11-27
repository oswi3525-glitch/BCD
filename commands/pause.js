// commands/pause.js - Tạm dừng nhạc
import { SlashCommandBuilder } from 'discord.js';
import { pause } from '../services/music.js';
import { requireAdmin } from '../services/admin.js';
import { errorEmbed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder().setName('pause').setDescription('Tạm dừng bài đang phát'),
  async execute(interaction) {
    if (!await requireAdmin(interaction)) return;
    try {
      pause(interaction.guildId);
      await interaction.reply('⏸️ Đã tạm dừng nhạc.');
    } catch (error) {
      await interaction.reply({ embeds: [errorEmbed(error?.message ?? error)], ephemeral: true });
    }
  },
};
