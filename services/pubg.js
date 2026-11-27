// services/pubg.js - Stats PUBG Mobile qua endpoint cộng đồng do bạn cấu hình (không có API công khai)
import axios from 'axios';
import { config } from '../utils/config.js';
import * as cache from './cache.js';

/**
 * PUBG Mobile không có API stats công khai chính thức.
 * Bạn cần trỏ PUBG_API_URL tới một API cộng đồng, dùng {uid} làm placeholder.
 * Ví dụ: https://your-api.example/player/{uid}
 */
export async function getPubgPlayer(rawUid) {
  const uid = String(rawUid ?? '').trim();
  if (!uid) throw new Error('Bạn chưa nhập UID PUBG Mobile.');

  return cache.wrap('pubg', uid, 10 * 60 * 1000, async () => {
    if (!config.pubgApiUrl) {
      throw new Error('Chưa cấu hình PUBG_API_URL. Xem .env.example để dùng API cộng đồng.');
    }
    if (!/^https?:\/\//i.test(config.pubgApiUrl)) {
      throw new Error('PUBG_API_URL phải bắt đầu bằng http:// hoặc https://.');
    }

    const url = config.pubgApiUrl.replace('{uid}', encodeURIComponent(uid));
    const response = await axios.get(url, {
      headers: config.pubgApiKey ? { Authorization: `Bearer ${config.pubgApiKey}` } : {},
      timeout: 12000,
    });

    const data = response.data?.data ?? response.data;
    if (!data || typeof data !== 'object') throw new Error(`API không trả dữ liệu cho UID ${uid}.`);

    return {
      uid: data.uid ?? data.id ?? uid,
      name: data.name ?? data.nickname ?? 'Không rõ',
      rank: data.rank ?? data.tier ?? data.currentRank ?? null,
      rating: data.rating ?? data.score ?? null,
      matches: data.matches ?? data.games ?? null,
      wins: data.wins ?? null,
      kills: data.kills ?? null,
      kd: data.kd ?? data.kdRatio ?? (data.kills && data.matches ? (data.kills / data.matches).toFixed(2) : null),
      winRate: data.winRate ?? (data.wins && data.matches ? `${((data.wins / data.matches) * 100).toFixed(1)}%` : null),
      season: data.season ?? null,
      source: new URL(url).hostname,
    };
  });
}
