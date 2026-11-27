// services/modelManager.js - Tự tải GGUF LFM2-350M nếu thiếu (stream, không buffer vào RAM)
import fs from 'node:fs';
import path from 'node:path';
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

async function ensure() {
  const target = path.resolve(config.modelPath);
  if (isValidModel(target)) return { path: target, downloaded: false };

  if (!config.modelAutoDownload) {
    throw new Error(
      `Không tìm thấy model hợp lệ tại ${target}. Hãy upload file GGUF hoặc bật MODEL_AUTO_DOWNLOAD=true.`,
    );
  }

  console.log('[Model] Chưa có GGUF, đang tải LFM2-350M Q4_K_M (~219MB) từ Hugging Face...');
  fs.mkdirSync(path.dirname(target), { recursive: true });

  try {
    const { resolveModelFile } = await import('node-llama-cpp');
    let lastPercent = -1;
    const resolved = await resolveModelFile(config.modelDownloadUrl, {
      directory: path.dirname(target),
      fileName: path.basename(target),
      cli: false,
      onProgress: ({ totalSize, downloadedSize }) => {
        if (!totalSize) return;
        const percent = Math.floor((downloadedSize / totalSize) * 10) * 10;
        if (percent !== lastPercent) {
          lastPercent = percent;
          console.log(`[Model] ${percent}% · ${Math.round(downloadedSize / 1048576)}/${Math.round(totalSize / 1048576)} MB`);
        }
      },
    });

    const downloaded = path.resolve(resolved);
    if (downloaded !== target) await fs.promises.rename(downloaded, target).catch(() => {});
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
