// services/admin.js - Kiểm tra quyền admin: ADMIN_IDS hoặc quyền Administrator Discord
import { PermissionFlagsBits } from 'discord.js';
import { config } from '../utils/config.js';

export function isAdmin(interaction) {
  if (config.adminIds.includes(String(interaction.user?.id))) return true;
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

/** Trả false và phản hồi ephemeral nếu người dùng không phải admin. */
export async function requireAdmin(interaction) {
  if (isAdmin(interaction)) return true;
  await interaction.reply({
    content: '🔒 Lệnh này chỉ dành cho admin (ADMIN_IDS hoặc quyền Administrator).',
    ephemeral: true,
  }).catch(() => {});
  return false;
}
