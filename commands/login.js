// commands/login.js - /login <mã hiệu> <mật khẩu>: xác thực trong DM, dùng cho chat cá nhân
import { SlashCommandBuilder } from 'discord.js';
import * as users from '../services/userStore.js';

export async function loginFlow(ctx, user, code, password, target) {
  if (!code || !password) {
    await target.reply('✏️ Dùng: `/login <mã hiệu> <mật khẩu>` (ví dụ `/login BND-ABCD-1234 mậtkhẩu`).').catch(() => {});
    return;
  }

  if (!users.verifyPassword(code, password)) {
    await target.reply('❌ Mã hiệu hoặc mật khẩu không đúng.').catch(() => {});
    return;
  }

  ctx.auth.set(user.id, String(code).toUpperCase());
  await target.reply(`✅ Đăng nhập thành công! BND sẽ nhớ mã hiệu \`${String(code).toUpperCase()}\` khi bạn chat riêng.`).catch(() => {});
}

export default {
  data: new SlashCommandBuilder()
    .setName('login')
    .setDescription('Đăng nhập bằng mã hiệu để BND nhớ bạn')
    .addStringOption((option) => option.setName('code').setDescription('Mã hiệu BND-XXXX-XXXX').setRequired(true))
    .addStringOption((option) => option.setName('password').setDescription('Mật khẩu nhận qua DM').setRequired(true)),
  async execute(interaction, ctx) {
    await loginFlow(
      ctx,
      interaction.user,
      interaction.options.getString('code', true),
      interaction.options.getString('password', true),
      interaction,
    );
  },
};
