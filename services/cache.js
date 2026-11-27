// services/cache.js - Cache JSON trên đĩa /tmp, tự dọn để không đầy disk trên Pterodactyl
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../utils/config.js';

let cleanupTimer = null;

function fileFor(namespace, key) {
  const hash = crypto.createHash('sha1').update(`${namespace}:${key}`).digest('hex');
  return path.join(config.cacheDir, `${namespace}-${hash}.json`);
}

function ensureDir() {
  try {
    fs.mkdirSync(config.cacheDir, { recursive: true });
  } catch (error) {
    console.warn('[Cache] Không tạo được thư mục cache:', error?.message ?? error);
  }
}

/** Đọc cache. Trả { hit: false } nếu hết hạn hoặc file hỏng. */
export async function get(namespace, key) {
  const file = fileFor(namespace, key);
  try {
    const raw = await fs.promises.readFile(file, 'utf8');
    const entry = JSON.parse(raw);
    if (entry.expiresAt <= Date.now()) return { hit: false };
    return { hit: true, value: entry.value };
  } catch {
    return { hit: false };
  }
}

/** Ghi cache theo kiểu temp + rename để không đọc phải file đang ghi dở. */
export async function set(namespace, key, value, ttl) {
  if (!(ttl > 0)) return;
  ensureDir();
  const file = fileFor(namespace, key);
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await fs.promises.writeFile(temp, JSON.stringify({ expiresAt: Date.now() + ttl, value }));
    await fs.promises.rename(temp, file);
  } catch (error) {
    console.warn('[Cache] Ghi thất bại:', error?.message ?? error);
    await fs.promises.unlink(temp).catch(() => {});
  }
}

/** Nếu trúng cache thì trả về, nếu không gọi loader rồi lưu lại. */
export async function wrap(namespace, key, ttl, loader) {
  const cached = await get(namespace, key);
  if (cached.hit) return cached.value;
  const value = await loader();
  await set(namespace, key, value, ttl);
  return value;
}

function cleanOnce() {
  ensureDir();
  try {
    const files = fs.readdirSync(config.cacheDir).map((name) => {
      const file = path.join(config.cacheDir, name);
      const stat = fs.statSync(file);
      return { file, mtime: stat.mtimeMs };
    });

    const now = Date.now();
    for (const entry of files) {
      // File *.tmp của tiến trình khác hoặc file hết hạn (đọc tiêu đề JSON)
      if (entry.file.endsWith('.tmp') && now - entry.mtime > 60000) {
        fs.unlinkSync(entry.file);
        continue;
      }
      try {
        const parsed = JSON.parse(fs.readFileSync(entry.file, 'utf8'));
        if (parsed.expiresAt <= now) fs.unlinkSync(entry.file);
      } catch {
        fs.unlinkSync(entry.file);
      }
    }

    let remaining = fs.readdirSync(config.cacheDir).map((name) => {
      const file = path.join(config.cacheDir, name);
      return { file, mtime: fs.statSync(file).mtimeMs, size: fs.statSync(file).size };
    });

    if (remaining.length > config.cacheMaxFiles) {
      remaining.sort((a, b) => a.mtime - b.mtime);
      for (const entry of remaining.slice(0, remaining.length - config.cacheMaxFiles)) fs.unlinkSync(entry.file);
      remaining = remaining.slice(remaining.length - config.cacheMaxFiles);
    }

    let bytes = remaining.reduce((sum, entry) => sum + entry.size, 0);
    remaining.sort((a, b) => a.mtime - b.mtime);
    for (const entry of remaining) {
      if (bytes <= config.cacheMaxBytes) break;
      fs.unlinkSync(entry.file);
      bytes -= entry.size;
    }
  } catch (error) {
    console.warn('[Cache] Dọn thất bại:', error?.message ?? error);
  }
}

export function startAutoCleanup() {
  try {
    ensureDir();
    cleanOnce();
    if (!cleanupTimer) {
      cleanupTimer = setInterval(cleanOnce, config.cacheCleanupInterval);
      cleanupTimer.unref();
    }
  } catch (error) {
    console.warn('[Cache] Khởi động dọn thất bại:', error?.message ?? error);
  }
}

export function stopAutoCleanup() {
  if (cleanupTimer) clearInterval(cleanupTimer);
  cleanupTimer = null;
}
