// commands/setweather.js - /setweather <thành phố>
import { SlashCommandBuilder } from 'discord.js';
import { getWeather } from '../services/weather.js';
import { COLORS } from '../utils/config.js';
import { embed, errorEmbed, fmtNumber } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder()
    .setName('setweather')
    .setDescription('Xem thời tiết hiện tại của một thành phố')
    .addStringOption((option) => option
      .setName('city')
      .setDescription('Tên thành phố, ví dụ: Hà Nội')
      .setRequired(true)),

  async execute(interaction) {
    await interaction.deferReply();
    try {
      const data = await getWeather(interaction.options.getString('city', true));
      const forecast = data.forecast.slice(0, 3).map((day) => ({
        name: new Date(`${day.date}T12:00:00`).toLocaleDateString('vi-VN'),
        value: `${fmtNumber(day.min)}° – ${fmtNumber(day.max)}° | Mưa ${day.rain ?? 0}%`,
        inline: false,
      }));

      await interaction.editReply({
        embeds: [embed({
          title: `🌤️ Thời tiết ${data.city}${data.country ? `, ${data.country}` : ''}`,
          description: `${data.description} · lúc ${data.observedAt ?? 'vừa xong'}`,
          color: COLORS.info,
          thumbnail: data.iconUrl,
          fields: [
            { name: '🌡️ Nhiệt độ', value: `${fmtNumber(data.temperature)}°C (cảm giác ${fmtNumber(data.feelsLike)}°C)`, inline: true },
            { name: '💧 Độ ẩm', value: `${fmtNumber(data.humidity)}%`, inline: true },
            { name: '💨 Gió', value: `${fmtNumber(data.windSpeed)} km/h`, inline: true },
            ...forecast,
          ],
          footer: 'Nguồn: Open-Meteo',
        })],
      });
    } catch (error) {
      await interaction.editReply({ embeds: [errorEmbed(error?.message ?? error)] });
    }
  },
};
