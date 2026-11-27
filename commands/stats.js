// commands/stats.js - /stats (admin): hiệu năng bot, RAM, uptime, số lệnh đã xử lý
import { SlashCommandBuilder } from 'discord.js';
import { requireAdmin } from '../services/admin.js';
import * as metrics from '../services/metrics.js';
import * as users from '../services/userStore.js';
import * as events from '../services/eventService.js';
import { config, COLORS } from '../utils/config.js';
import { embed } from '../utils/index.js';

export default {
  data: new SlashCommandBuilder().setName('stats').setDescription('[ADMIN] Xem hiệu năng và trạng thái BND'),

  async execute(interaction, ctx) {
    if (!await requireAdmin(interaction)) return;
    const data = metrics.snapshot();
    const operations = data.operations
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((item) => `${item.name}: ${item.count} lần · tb ${item.avgMs}ms · max ${item.maxMs}ms`)
      .join('\n') || 'Chưa có lệnh nào được đo.';

    await interaction.reply({
      embeds: [embed({
        title: '📊 Hiệu năng BND',
        description: `Uptime ${Math.floor(data.uptimeSeconds / 60)}p${data.uptimeSeconds % 60}s · Node ${data.node}`,
        color: COLORS.success,
        fields: [
          { name: '🧠 RAM', value: `RSS ${data.rssMB}MB · Heap ${data.heapMB}MB`, inline: true },
          { name: '🤖 Model LFM2', value: ctx.ai.isReady() ? (ctx.ai.isBusy() ? 'đang xử lý' : 'sẵn sàng') : 'chưa tải', inline: true },
          { name: '👥 Mã hiệu', value: String(users.count()), inline: true },
          { name: '🎉 Sự kiện', value: events.getEvent()?.name ?? 'không có', inline: true },
          { name: '🌐 HTTP API', value: config.httpEnabled ? `bật (:${config.httpPort})` : 'tắt', inline: true },
          { name: '⚡ Thao tác', value: operations, inline: false },
        ],
        footer: 'Đo bằng process.memoryUsage và thời gian xử lý thực tế',
      })],
      ephemeral: true,
    });
  },
};
