// services/freefire.js - Free Fire qua API cộng đồng do bạn cấu hình (cần token)
import axios from 'axios';
import { config } from '../utils/config.js';
import * as cache from './cache.js';

/** FF_API_URL trả JSON, dùng {uid} làm placeholder; FF_TOKEN gửi qua header Authorization. */
export async function getFreeFirePlayer(rawUid) {
  const uid = String(rawUid ?? '').trim();
  if (!uid) throw new Error('Bạn chưa nhập UID Free Fire.');

  return cache.wrap('freefire', uid, 10 * 60 * 1000, async () => {
    if (!config.ffApiUrl || !config.ffToken) {
      throw new Error('Chưa cấu hình FF_API_URL và FF_TOKEN. Xem .env.example.');
    }
    if (!/^https?:\/\//i.test(config.ffApiUrl)) {
      throw new Error('FF_API_URL phải bắt đầu bằng http:// hoặc https://.');
    }

    const url = config.ffApiUrl.replace('{uid}', encodeURIComponent(uid));
    const response = await axios.get(url, {
      headers: { Authorization: `Bearer ${config.ffToken}` },
      timeout: 12000,
    });

    const data = response.data?.data ?? response.data?.player ?? response.data;
    if (!data || typeof data !== 'object') throw new Error(`API không trả dữ liệu cho UID ${uid}.`);

    return {
      uid: data.uid ?? data.userId ?? uid,
      name: data.nickname ?? data.name ?? 'Không rõ',
      level: data.level ?? null,
      rank: data.rank ?? data.tier ?? null,
      rating: data.rating ?? data.points ?? null,
      likes: data.likes ?? null,
      kd: data.kd ?? data.kdRatio ?? null,
      headshotRate: data.headshotRate ?? null,
      region: data.region ?? null,
      source: new URL(url).hostname,
    };
  });
}
