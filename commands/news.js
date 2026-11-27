// commands/news.js - /news: tin mới nhất kèm tiêu đề, link, thumbnail
import { SlashCommandBuilder } from 'discord.js';
import { getNews } from '../services/news.js';
import { COLORS } from '../utils/config.js';
import { embed, errorEmbed, truncate } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder()
    .setName('news')
    .setDescription('Đọc tin mới nhất từ VnExpress, Thanh Niên, Tuổi Trẻ'),

  async execute(interaction) {
    await interaction.deferReply();
    try {
      const articles = await getNews(8);
      const fields = articles.slice(0, 8).map((item, index) => ({
        name: `${index + 1}. [${truncate(item.title, 90)}](${item.link})`,
        value: `${item.source}${item.pubDate ? ` · ${item.pubDate}` : ''}${item.description ? ` — ${truncate(item.description, 100)}` : ''}`,
        inline: false,
      }));

      await interaction.editReply({
        embeds: [embed({
          title: '📰 Tin tức mới nhất',
          description: 'Cập nhật từ các báo Việt Nam.',
          color: COLORS.info,
          thumbnail: articles.find((item) => item.thumbnail)?.thumbnail,
          fields,
          footer: 'Bấm vào tiêu đề để đọc bài gốc',
        })],
      });
    } catch (error) {
      await interaction.editReply({ embeds: [errorEmbed(error?.message ?? error)] });
    }
  },
};
