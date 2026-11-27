// services/modelManager.js - Tự tải GGUF bằng fetch stream (không cần build)
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../utils/config.js';

let pending = null;

function isValidModel(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size < config.modelMinBytes) return false;
    const descriptor = fs.openSync(file, 'r');
    try {
      const magic = Buffer.alloc(4);
      fs.readSync(descriptor, magic, 0, 4, 0);
      return magic.toString('ascii') === 'GGUF';
    } finally {
      fs.closeSync(descriptor);
    }
  } catch {
    return false;
  }
}

/** Tải stream xuống file tạm rồi rename, không buffer cả trăm MB trong RAM. */
async function download(url, target) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'BND/2.0 (+llama-server)' },
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} khi tải ${url}`);
  }

  const total = Number(response.headers.get('content-length')) || 0;
  const temp = `${target}.${process.pid}.tmp`;
  let downloaded = 0;
  let lastPercent = -1;

  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      downloaded += chunk.byteLength;
      if (total) {
        const percent = Math.floor((downloaded / total) * 10) * 10;
        if (percent !== lastPercent) {
          lastPercent = percent;
          console.log(`[Model] ${percent}% · ${Math.round(downloaded / 1048576)}/${Math.round(total / 1048576)} MB`);
        }
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(temp));
    await fs.promises.rename(temp, target);
  } catch (error) {
    await fs.promises.unlink(temp).catch(() => {});
    throw error;
  }
}

async function ensure() {
  const target = path.resolve(config.modelPath);
  if (isValidModel(target)) return { path: target, downloaded: false };

  if (!config.modelAutoDownload) {
    throw new Error(
      `Không tìm thấy model hợp lệ tại ${target}. Hãy upload file GGUF hoặc bật MODEL_AUTO_DOWNLOAD=true.`,
    );
  }

  console.log(`[Model] Chưa có GGUF, đang tải ${path.basename(config.modelPath)} từ Hugging Face...`);
  fs.mkdirSync(path.dirname(target), { recursive: true });

  try {
    await download(config.modelDownloadUrl, target);
    if (!isValidModel(target)) throw new Error('File tải về không phải GGUF hợp lệ hoặc dung lượng quá nhỏ.');
    console.log(`[Model] Đã sẵn sàng ${path.basename(target)} (${Math.round(fs.statSync(target).size / 1048576)}MB).`);
    return { path: target, downloaded: true };
  } catch (error) {
    throw new Error(
      `Tự tải model thất bại: ${error?.message ?? error}. ` +
      `Bạn có thể upload thủ công ${target} hoặc đổi MODEL_DOWNLOAD_URL.`,
    );
  }
}

/** Chỉ tải một lần dù nhiều nơi gọi cùng lúc. */
export async function ensureModel() {
  if (!pending) pending = ensure().finally(() => { pending = null; });
  return pending;
}
