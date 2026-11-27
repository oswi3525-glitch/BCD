// commands/stock.js - /stock <mã>: giá, biến động + biểu đồ QuickChart
import { SlashCommandBuilder } from 'discord.js';
import { getStock, buildChartUrl } from '../services/stock.js';
import { COLORS } from '../utils/config.js';
import { embed, errorEmbed, fmtNumber } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder()
    .setName('stock')
    .setDescription('Xem giá chứng khoán và biểu đồ')
    .addStringOption((option) => option
      .setName('symbol')
      .setDescription('Mã cổ phiếu, ví dụ: FPT, AAPL')
      .setRequired(true)),

  async execute(interaction) {
    await interaction.deferReply();
    try {
      const data = await getStock(interaction.options.getString('symbol', true));
      const up = Number(data.change) >= 0;
      const arrow = up ? '📈' : '📉';

      await interaction.editReply({
        embeds: [embed({
          title: `${arrow} ${data.symbol} — ${data.name}`,
          description: `${fmtNumber(data.price)} ${data.currency} ${data.exchange ? `· ${data.exchange}` : ''}`,
          color: up ? COLORS.success : COLORS.error,
          image: buildChartUrl(data),
          fields: [
            {
              name: 'Biến động',
              value: `${up ? '+' : ''}${fmtNumber(data.change)} (${up ? '+' : ''}${fmtNumber(data.changePercent)}%)`,
              inline: true,
            },
            { name: 'Cao / Thấp', value: `${fmtNumber(data.high)} / ${fmtNumber(data.low)}`, inline: true },
            { name: 'Khối lượng', value: fmtNumber(data.volume), inline: true },
          ],
          footer: `Nguồn: ${data.source}`,
        })],
      });
    } catch (error) {
      await interaction.editReply({ embeds: [errorEmbed(error?.message ?? error)] });
    }
  },
};
