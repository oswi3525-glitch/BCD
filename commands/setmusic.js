// commands/setmusic.js - /setmusic <link hoặc tên bài>
import { SlashCommandBuilder } from 'discord.js';
import { play, getQueue } from '../services/music.js';
import { requireAdmin } from '../services/admin.js';
import { COLORS } from '../utils/config.js';
import { embed, errorEmbed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder()
    .setName('setmusic')
    .setDescription('Phát nhạc YouTube vào kênh thoại')
    .addStringOption((option) => option
      .setName('query')
      .setDescription('Tên bài hát hoặc link YouTube')
      .setRequired(true)),

  async execute(interaction) {
    if (!await requireAdmin(interaction)) return;
    await interaction.deferReply();
    try {
      const result = await play(interaction);
      const { track } = result;
      await interaction.editReply({
        embeds: [embed({
          title: result.queued ? '🎵 Đã thêm vào hàng đợi' : '🎵 Đang phát',
          description: `[${track.title}](${track.url})`,
          color: COLORS.success,
          thumbnail: track.thumbnail,
          fields: [{ name: 'Số bài trong hàng đợi', value: String(getQueue(interaction.guildId).tracks.length), inline: true }],
        })],
      });
    } catch (error) {
      await interaction.editReply({ embeds: [errorEmbed(error?.message ?? error)] });
    }
  },
};
