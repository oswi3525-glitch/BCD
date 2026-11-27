// services/steam.js - Steam Store API công khai (rewrite của steam-games-mcp, không spawn MCP)
import axios from 'axios';
import { config } from '../utils/config.js';
import { stripHtml } from '../utils/index.js';
import * as cache from './cache.js';

export async function getGame(name) {
  const term = String(name ?? '').trim();
  if (!term) throw new Error('Bạn chưa nhập tên game.');
  return cache.wrap('steam', term.toLowerCase(), 30 * 60 * 1000, () => fetchGame(term));
}

async function fetchGame(term) {
  const { data: search } = await axios.get('https://store.steampowered.com/api/storesearch/', {
    params: { term, l: config.steamLanguage, cc: config.steamCountry },
    timeout: 10000,
    family: 4,
  });

  const item = search?.items?.find((entry) => entry.type === 'app') ?? search?.items?.[0];
  if (!item?.id) throw new Error(`Không tìm thấy game "${term}" trên Steam.`);

  const [detailsRes, reviewsRes] = await Promise.all([
    axios.get('https://store.steampowered.com/api/appdetails', {
      params: { appids: item.id, cc: config.steamCountry, l: config.steamLanguage },
      timeout: 10000,
    }).catch(() => null),
    axios.get(`https://store.steampowered.com/appreviews/${item.id}`, {
      params: { json: 1, language: 'all', purchase_type: 'all', num_per_page: 0 },
      timeout: 10000,
    }).catch(() => null),
  ]);

  const info = detailsRes?.data?.[String(item.id)]?.data ?? {};
  const summary = reviewsRes?.data?.query_summary ?? {};
  const price = info.is_free
    ? 'Miễn phí'
    : (info.price_overview?.final_formatted
      ?? (item.price?.final != null ? `$${(item.price.final / 100).toFixed(2)}` : 'Không rõ'));

  return {
    appId: item.id,
    name: info.name ?? item.name,
    description: stripHtml(info.short_description).slice(0, 320) || 'Không có mô tả.',
    price,
    originalPrice: info.price_overview?.initial_formatted ?? null,
    discount: info.price_overview?.discount_percent ?? 0,
    genres: (info.genres ?? []).map((genre) => genre.description).join(', ') || 'Không rõ',
    developer: info.developers?.join(', ') ?? 'Không rõ',
    releaseDate: info.release_date?.date ?? 'Không rõ',
    metascore: info.metacritic?.score ?? null,
    reviewScore: summary.review_score_desc ?? null,
    positive: summary.total_positive ?? null,
    negative: summary.total_negative ?? null,
    image: info.header_image ?? item.tiny_image ?? null,
    url: `https://store.steampowered.com/app/${item.id}/`,
  };
}
