// services/registerCommands.js - Nạp module lệnh và đăng ký slash command qua Discord REST
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Collection, REST, Routes } from 'discord.js';
import { config } from '../utils/config.js';

const commandsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../commands');

/** Đọc mọi file *.js trong commands/, bỏ qua index.js. */
export async function loadCommands() {
  const commands = new Collection();
  for (const name of fs.readdirSync(commandsDir).filter((file) => file.endsWith('.js') && file !== 'index.js')) {
    try {
      const module = await import(pathToFileURL(path.join(commandsDir, name)).href);
      const command = module.default;
      if (!command?.data?.name || typeof command.execute !== 'function') {
        console.warn(`[Commands] Bỏ qua ${name}: thiếu data.name hoặc execute()`);
        continue;
      }
      commands.set(command.data.name, command);
    } catch (error) {
      console.error(`[Commands] Không nạp được ${name}:`, error?.message ?? error);
    }
  }
  return commands;
}

export async function registerCommands(commands) {
  if (!config.clientId) throw new Error('Thiếu DISCORD_CLIENT_ID.');
  const body = commands.map((command) => command.data.toJSON());
  const rest = new REST({ version: '10' }).setToken(config.token);
  const route = config.guildId
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);
  await rest.put(route, { body });
  return { count: body.length, scope: config.guildId ? `guild ${config.guildId}` : 'global' };
}
