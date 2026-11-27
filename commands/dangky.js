// commands/dangky.js - /dangky: tạo mã hiệu riêng + tên/mật khẩu, gửi qua tin nhắn riêng
import { SlashCommandBuilder } from 'discord.js';
import * as users from '../services/userStore.js';
import { checkCooldown } from '../utils/index.js';

function reply(target, content) {
  // Message.reply không nhận ephemeral: chỉ dùng khi target là interaction
  if (typeof target.deferReply === 'function') {
    return target.reply({ content, ephemeral: true }).catch(() => target.reply(content).catch(() => {}));
  }
  return target.reply(content).catch(() => {});
}

export async function registerFlow(ctx, user, target) {
  const wait = checkCooldown(ctx.cooldowns, `dangky:${user.id}`, 3600);
  if (wait) {
    await reply(target, `⏳ Bạn vừa đăng ký. Thử lại sau ${wait}s.`);
    return;
  }

  const existing = users.findByDiscord(user.id);
  if (existing) {
    await reply(target, `✅ Bạn đã có mã hiệu \`${existing.code}\`. Giữ lấy mã này nhé.`);
    return;
  }

  let created;
  try {
    created = await users.createUser(user.id);
  } catch (error) {
    await reply(target, `❌ Tạo mã hiệu thất bại: ${error?.message ?? error}`);
    return;
  }

  const dm =
    `🎉 **BND đã tạo tài khoản cho bạn**\n` +
    `Mã hiệu: \`${created.code}\`\n` +
    `Tên đăng nhập: \`${created.username}\`\n` +
    `Mật khẩu: \`${created.password}\`\n\n` +
    `Hãy giữ lại thông tin này. Dùng \`/login <mã hiệu> <mật khẩu>\` trong tin nhắn riêng để BND nhớ bạn, ` +
    `và \`/diemanh <mã redeem>\` khi có sự kiện.`;

  try {
    await user.send(dm);
    await reply(target, '✅ Mình đã gửi mã hiệu, tên và mật khẩu qua tin nhắn riêng. Giữ lấy nhé!');
  } catch (error) {
    console.warn('[DangKy] Không gửi được DM:', error?.message ?? error);
    await reply(target, '⚠️ Mình không gửi được tin nhắn riêng. Hãy bật "Cho phép DM từ thành viên server" rồi thử lại.');
  }
}

export default {
  data: new SlashCommandBuilder()
    .setName('dangky')
    .setDescription('Tạo mã hiệu riêng và nhận tên/mật khẩu qua tin nhắn riêng'),
  async execute(interaction, ctx) {
    await registerFlow(ctx, interaction.user, interaction);
  },
};
