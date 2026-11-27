// services/userStore.js - Lưu mã hiệu/tài khoản bằng JSON, mật khẩu băm scrypt (không lưu plaintext)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../utils/config.js';
import { createQueue } from '../utils/lock.js';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const ALNUM = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const saveQueue = createQueue();
let state = { users: {} };

function randomString(length, alphabet) {
  let value = '';
  for (let index = 0; index < length; index++) value += alphabet[crypto.randomInt(alphabet.length)];
  return value;
}

export function init() {
  try {
    fs.mkdirSync(path.dirname(config.userDataFile), { recursive: true });
    const parsed = JSON.parse(fs.readFileSync(config.userDataFile, 'utf8'));
    state = { users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {} };
    console.log(`[Users] Đã tải ${Object.keys(state.users).length} mã hiệu.`);
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn('[Users] Không đọc được file users:', error?.message ?? error);
    state = { users: {} };
  }
}

function persist() {
  return saveQueue.run(async () => {
    const temp = `${config.userDataFile}.${process.pid}.tmp`;
    try {
      await fs.promises.writeFile(temp, JSON.stringify(state, null, 2));
      await fs.promises.rename(temp, config.userDataFile);
    } catch (error) {
      console.error('[Users] Lưu thất bại:', error?.message ?? error);
      await fs.promises.unlink(temp).catch(() => {});
    }
  });
}

export function findByDiscord(discordId) {
  const id = String(discordId);
  return Object.values(state.users).find((user) => user.discordId === id) ?? null;
}

export function findByCode(code) {
  return state.users[String(code ?? '').trim().toUpperCase()] ?? null;
}

export async function createUser(discordId) {
  let code;
  do {
    code = `BND-${randomString(4, UPPER)}-${randomString(4, UPPER)}`;
  } while (state.users[code]);

  const username = `bnd_${randomString(8, LOWER)}`;
  const password = randomString(16, ALNUM);
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');

  state.users[code] = {
    code,
    username,
    salt,
    passwordHash,
    discordId: String(discordId),
    createdAt: new Date().toISOString(),
    spins: 0,
    gifts: [],
    pity: { card10k: 0, garena50k: 0 },
    lastCheckin: {},
  };
  await persist();
  return { code, username, password };
}

export function verifyPassword(code, password) {
  const user = findByCode(code);
  if (!user) return false;
  const actual = crypto.scryptSync(String(password), user.salt, 64);
  const expected = Buffer.from(user.passwordHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** Cập nhật user rồi lưu xuống đĩa; updater được phép thay đổi object truyền vào. */
export async function updateUser(code, updater) {
  const user = findByCode(code);
  if (!user) throw new Error('Mã hiệu không tồn tại.');
  const result = updater(user);
  await persist();
  return result;
}

/** Chỉ các field an toàn, dùng cho HTTP API. */
export function publicView(user) {
  if (!user) return null;
  return {
    code: user.code,
    username: user.username,
    discordId: user.discordId,
    createdAt: user.createdAt,
    spins: user.spins ?? 0,
    gifts: (user.gifts ?? []).slice(-10),
  };
}

export function count() {
  return Object.keys(state.users).length;
}
