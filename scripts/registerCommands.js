// scripts/registerCommands.js - Đăng ký slash command thủ công: node scripts/registerCommands.js
import 'dotenv/config';
import { config } from '../utils/config.js';
import { loadCommands, registerCommands } from '../services/registerCommands.js';

if (!config.token || !config.clientId) {
  console.error('❌ Cần DISCORD_TOKEN và DISCORD_CLIENT_ID trong .env.');
  process.exit(1);
}

try {
  const commands = await loadCommands();
  const result = await registerCommands(commands);
  console.log(`✅ Đã đăng ký ${result.count} lệnh (${result.scope}).`);
} catch (error) {
  console.error('❌ Đăng ký thất bại:', error?.message ?? error);
  process.exitCode = 1;
}
