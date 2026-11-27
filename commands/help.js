// commands/help.js - Danh sách lệnh (đã bỏ game, thêm đăng ký/quà/admin)
import { SlashCommandBuilder } from 'discord.js';
import { COLORS } from '../utils/config.js';
import { embed } from '../utils/index.js';

const COMMANDS = [
  ['/chat <nội dung>', 'Trò chuyện với BND (hoặc tag bot / nhắn riêng)'],
  ['/setweather <thành phố>', 'Thời tiết kèm icon'],
  ['/stock <mã>', 'Giá, biến động, biểu đồ'],
  ['/news', 'Tin mới từ báo Việt Nam'],
  ['/dangky', 'Tạo mã hiệu + tên/mật khẩu (gửi qua DM)'],
  ['/login <mã> <mk>', 'Đăng nhập trong DM để BND nhớ bạn'],
  ['/diemanh <redeem>', 'Điểm danh nhận quà — CHỈ trong DM'],
  ['/setmusic <link/tên>', '🔒 Admin: phát nhạc YouTube'],
  ['/pause /resume /skip', '🔒 Admin: điều khiển nhạc'],
  ['/stop /leave', '🔒 Admin: dừng nhạc / rời kênh'],
  ['/event <action>', '🔒 Admin: mở/đóng sự kiện lễ'],
  ['/stats', '🔒 Admin: hiệu năng, RAM, uptime'],
];

export default {
  data: new SlashCommandBuilder().setName('help').setDescription('Xem danh sách lệnh của BND'),
  async execute(interaction) {
    await interaction.reply({
      embeds: [embed({
        title: '🤖 BND — BitNetDiscord',
        description: 'Qwen2.5-0.5B-Instruct chạy local, xử lý tuần tự. Không còn lệnh game.',
        color: COLORS.info,
        fields: COMMANDS.map(([name, value]) => ({ name, value, inline: false })),
        footer: 'Nhắn riêng với BND để chat và điểm danh quà',
      })],
    });
  },
};
