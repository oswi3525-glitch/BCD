// commands/resume.js - Tiếp tục nhạc
import { SlashCommandBuilder } from 'discord.js';
import { resume } from '../services/music.js';
import { requireAdmin } from '../services/admin.js';
import { errorEmbed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder().setName('resume').setDescription('Tiếp tục bài đang phát'),
  async execute(interaction) {
    if (!await requireAdmin(interaction)) return;
    try {
      resume(interaction.guildId);
      await interaction.reply('▶️ Tiếp tục phát nhạc.');
    } catch (error) {
      await interaction.reply({ embeds: [errorEmbed(error?.message ?? error)], ephemeral: true });
    }
  },
};
