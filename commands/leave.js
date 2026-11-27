// commands/leave.js - Bot rời kênh thoại
import { SlashCommandBuilder } from 'discord.js';
import { leave } from '../services/music.js';
import { requireAdmin } from '../services/admin.js';
import { errorEmbed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder().setName('leave').setDescription('Bắt BND rời kênh thoại'),
  async execute(interaction) {
    if (!await requireAdmin(interaction)) return;
    try {
      leave(interaction.guildId);
      await interaction.reply('👋 BND đã rời kênh thoại.');
    } catch (error) {
      await interaction.reply({ embeds: [errorEmbed(error?.message ?? error)], ephemeral: true });
    }
  },
};
