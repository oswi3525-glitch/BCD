// services/game.js - Dữ liệu game: Liên Quân, Liên Minh, Free Fire, PUBG Mobile
import axios from 'axios';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeName } from '../utils/index.js';
import * as cache from './cache.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8'));
  } catch (error) {
    console.error(`[Game] Không đọc được data/${file}:`, error?.message ?? error);
    return null;
  }
}

// ========================= LIÊN QUÂN =========================

export function listLienQuanHeroes() {
  return readJson('lianquan.json')?.heroes?.map((hero) => hero.name) ?? [];
}

export function findLienQuanHero(name) {
  const data = readJson('lianquan.json');
  if (!data) return null;

  const query = normalizeName(name);
  if (!query) return null;

  const exact = data.heroes.find((hero) =>
    [hero.name, ...(hero.aliases ?? [])].some((item) => normalizeName(item) === query),
  );
  if (exact) return exact;

  return data.heroes.find((hero) =>
    [hero.name, ...(hero.aliases ?? [])].some((item) => {
      const value = normalizeName(item);
      return value.length >= 3 && (value.includes(query) || query.includes(value));
    }),
  ) ?? null;
}

/**
 * Lấy thông tin tướng: API cộng đồng -> wiki (Puppeteer stateless, tùy chọn) -> JSON tĩnh.
 * Mặc định KHÔNG bật Puppeteer để tiết kiệm RAM; bật khi cần bằng ENABLE_WIKI_SCRAPE=true.
 */
export async function getLienQuanHero(name) {
  return cache.wrap('lq', String(name ?? '').toLowerCase(), 60 * 60 * 1000, () => fetchLienQuanHero(name));
}

async function fetchLienQuanHero(name) {
  const apiUrl = process.env.MLBB_API_URL;
  if (apiUrl) {
    try {
      const { data } = await axios.get(apiUrl, { params: { name }, timeout: 8000 });
      if (data && (data.name || data.counters)) return data;
    } catch (error) {
      console.warn('[Game] MLBB API lỗi, dùng dữ liệu tĩnh:', error?.message ?? error);
    }
  }

  let hero = findLienQuanHero(name);

  if (!hero || process.env.ENABLE_WIKI_SCRAPE === 'true') {
    try {
      const { scrapeLienQuanHero } = await import('./scraper.js');
      const scraped = await scrapeLienQuanHero(name);
      if (scraped) {
        hero = {
          ...(hero ?? {}),
          ...scraped,
          role: scraped.role || hero?.role || '',
          counters: scraped.counters.length ? scraped.counters : (hero?.counters ?? []),
          arcana: scraped.arcana || hero?.arcana || '',
          build: scraped.build || hero?.build || '',
        };
      }
    } catch (error) {
      console.warn('[Game] Bỏ qua scrape wiki:', error?.message ?? error);
    }
  }

  if (!hero) throw new Error(`Không tìm thấy tướng "${name}". Hãy thử /help để xem danh sách.`);
  return hero;
}

/** Phân tích đội hình địch và gợi ý tướng khắc chế từ dữ liệu tĩnh */
export function analyzeLienQuanTeam(text) {
  const data = readJson('lianquan.json');
  if (!data) return null;

  const normalized = normalizeName(text);
  const detected = data.heroes.filter((hero) =>
    [hero.name, ...(hero.aliases ?? [])].some((item) => {
      const value = normalizeName(item);
      return value.length >= 3 && normalized.includes(value);
    }),
  );
  if (!detected.length) return null;

  const scores = new Map();
  for (const hero of detected) {
    for (const counter of hero.counters ?? []) {
      scores.set(counter, (scores.get(counter) ?? 0) + 1);
    }
  }
  // Không gợi ý lại chính tướng địch
  for (const hero of detected) scores.delete(hero.name);

  const suggestions = [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, score]) => ({
      name,
      score,
      hero: data.heroes.find((hero) => hero.name === name) ?? null,
    }));

  return { detected, suggestions };
}

// ========================= LIÊN MINH HUYỀN THOẠI =========================

let ddragonCache = null;

async function getDdragon() {
  if (ddragonCache) return ddragonCache;

  const { data: versions } = await axios.get('https://ddragon.leagueoflegends.com/api/versions.json', { timeout: 8000 });
  const version = versions?.[0];
  if (!version) throw new Error('Không lấy được phiên bản Data Dragon.');

  const loadChampions = (locale) =>
    axios.get(`https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`, { timeout: 8000 });

  let response;
  try {
    response = await loadChampions('vi_VN');
  } catch {
    response = await loadChampions('en_US');
  }

  ddragonCache = { version, champions: response.data?.data ?? {} };
  return ddragonCache;
}

export async function getLolChampion(name) {
  return cache.wrap('lol', String(name ?? '').toLowerCase(), 24 * 60 * 60 * 1000, () => fetchLolChampion(name));
}

async function fetchLolChampion(name) {
  const query = normalizeName(name);
  if (!query) throw new Error('Bạn chưa nhập tên tướng.');

  const staticData = readJson('lol.json');
  const staticChampion = staticData?.champions?.find((champion) =>
    [champion.name, ...(champion.aliases ?? [])].some((item) => normalizeName(item) === query),
  );

  const { version, champions } = await getDdragon();
  const found = Object.entries(champions).find(([id, champion]) =>
    normalizeName(id).includes(query) ||
    normalizeName(champion.name).includes(query) ||
    normalizeName(champion.title).includes(query),
  );

  if (!found && !staticChampion) throw new Error(`Không tìm thấy tướng "${name}" trong Liên Minh.`);

  const [id, champion] = found ?? [staticChampion.name, staticChampion];

  return {
    id,
    name: champion?.name ?? staticChampion?.name ?? name,
    title: champion?.title ?? '',
    image: champion?.image?.full
      ? `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${champion.image.full}`
      : null,
    url: `https://www.op.gg/champions/${id}`,
    runes: staticChampion?.runes ?? 'Chưa có dữ liệu tĩnh cho tướng này.',
    build: staticChampion?.build ?? 'Chưa có dữ liệu tĩnh cho tướng này.',
    counters: staticChampion?.counters ?? [],
    tips: staticChampion?.tips ?? '',
    hasStaticData: Boolean(staticChampion),
  };
}

// ========================= FREE FIRE =========================

let ffApiPromise = null;

async function getFreeFireClient() {
  if (!ffApiPromise) {
    ffApiPromise = import('ffapis').then(({ FreeFireAPI }) => new FreeFireAPI());
  }
  return ffApiPromise;
}

/** Lấy stats Free Fire qua thư viện ffapis (có thể thất bại do API Garena thay đổi) */
export async function getFreeFireStats(uid) {
  return cache.wrap('ff', String(uid ?? '').replace(/\D/g, ''), 5 * 60 * 1000, () => fetchFreeFireStats(uid));
}

async function fetchFreeFireStats(uid) {
  const cleanUid = String(uid ?? '').replace(/\D/g, '');
  if (!cleanUid) throw new Error('UID không hợp lệ. Ví dụ: /freefire 1234567890');

  const api = await getFreeFireClient();
  const [profile, stats, items] = await Promise.all([
    api.getPlayerProfile(cleanUid).catch(() => null),
    api.getPlayerStats(cleanUid, 'br', 'ranked').catch(() => null),
    api.getPlayerItems(cleanUid).catch(() => null),
  ]);

  if (!profile && !stats) throw new Error('Không lấy được dữ liệu người chơi này (có thể UID sai hoặc API tạm lỗi).');

  const basic = profile?.basicinfo ?? {};
  const itemList = items?.items ?? {};

  return {
    uid: cleanUid,
    nickname: basic.nickname ?? 'Không rõ',
    level: basic.level ?? 0,
    region: basic.region ?? 'Không rõ',
    signature: basic.signature ?? '',
    liked: basic.liked ?? '0',
    clan: profile?.claninfo?.clanname ?? null,
    stats: flattenStats(stats),
    items: {
      outfits: (itemList.outfit ?? []).slice(0, 4).map((item) => item.name),
      skills: (itemList.skills?.equipped ?? []).slice(0, 4).map((item) => item.name),
      weapons: (itemList.weapons?.shown_skins ?? []).slice(0, 4).map((item) => item.name),
      pet: itemList.pet?.name ?? null,
    },
  };
}

/** ffapis trả về stats dạng record khó đoán -> lọc các trường có ý nghĩa */
function flattenStats(stats) {
  if (!stats || typeof stats !== 'object') return [];
  const buckets = [stats.solostats, stats.duostats, stats.quadstats].filter(Boolean);
  const rows = [];

  for (const bucket of buckets) {
    for (const [key, value] of Object.entries(bucket)) {
      if (typeof value !== 'number' && typeof value !== 'string') continue;
      rows.push({ key: prettyKey(key), value });
    }
  }

  const priority = /rank|kill|win|match|kd|point/i;
  return rows.filter((row) => priority.test(row.key)).slice(0, 12);
}

function prettyKey(key) {
  return String(key)
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .trim();
}

// ========================= PUBG MOBILE =========================

/**
 * PUBG Mobile không có API công khai ổn định.
 * - Nếu đặt PUBG_API_URL (có {uid}) -> gọi API cộng đồng đó.
 * - Nếu đặt PUBG_API_KEY -> dùng API chính thức của PUBG (PC) theo tên.
 */
export async function getPubgStats(input) {
  return cache.wrap('pubg', String(input ?? '').trim().toLowerCase(), 5 * 60 * 1000, () => fetchPubgStats(input));
}

async function fetchPubgStats(input) {
  const uid = String(input ?? '').trim();
  if (!uid) throw new Error('Bạn chưa nhập UID hoặc tên người chơi.');

  if (process.env.PUBG_API_URL) {
    const url = process.env.PUBG_API_URL.replace('{uid}', encodeURIComponent(uid));
    const { data } = await axios.get(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (BND Discord Bot)' },
      timeout: 10000,
    });
    return normalizePubg(data, uid);
  }

  if (process.env.PUBG_API_KEY) {
    const { data } = await axios.get(
      `https://api.pubg.com/shards/steam/players?filter[playerNames]=${encodeURIComponent(uid)}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.PUBG_API_KEY}`,
          Accept: 'application/vnd.api+json',
        },
        timeout: 10000,
      },
    );
    const player = data?.data?.[0];
    if (!player) throw new Error(`Không tìm thấy người chơi "${uid}".`);
    return {
      name: player.attributes?.name ?? uid,
      id: player.id,
      stats: player.attributes?.stats ?? {},
    };
  }

  throw new Error(
    'Chưa cấu hình nguồn dữ liệu PUBG. Hãy đặt PUBG_API_URL (API cộng đồng, mẫu: https://.../player/{uid}) hoặc PUBG_API_KEY trong file .env.',
  );
}

function normalizePubg(data, uid) {
  const player = data?.data ?? data?.player ?? data ?? {};
  return {
    name: player.nickname ?? player.name ?? player.playerName ?? uid,
    id: player.uid ?? player.id ?? uid,
    rank: player.rank ?? player.tier ?? player.currentRank ?? 'Không rõ',
    kd: player.kd ?? player.kdRatio ?? player.K_D ?? 'Không rõ',
    wins: player.wins ?? player.chickenDinner ?? player.winCount ?? 'Không rõ',
    matches: player.matches ?? player.roundsPlayed ?? player.totalMatches ?? 'Không rõ',
    raw: player,
  };
}
