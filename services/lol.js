// services/lol.js - Liên Minh: cào OP.GG/U.GG bằng Puppeteer stateless (không dùng JSON tĩnh)
import * as cache from './cache.js';
import { scrapeFirstAvailable } from './scraper.js';

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export async function getChampion(query) {
  const name = String(query ?? '').trim();
  if (!name) throw new Error('Bạn chưa nhập tên tướng.');

  return cache.wrap('lol-scrape', name.toLowerCase(), 30 * 60 * 1000, async () => {
    const slug = slugify(name);
    const urls = [
      `https://op.gg/champions/${slug}/build`,
      `https://u.gg/lol/champions/${slug}/build`,
    ];

    const data = await scrapeFirstAvailable(`lol:${slug}`, urls, [
      { name: 'runes', match: ['runes', 'bảng ngọc', 'ngọc'] },
      { name: 'build', match: ['build', 'items', 'trang bị'] },
      { name: 'counters', match: ['counter', 'matchup', 'khắc chế'] },
      { name: 'skills', match: ['skill order', 'skills', 'kỹ năng'] },
    ]);

    const ddragonId = slug.charAt(0).toUpperCase() + slug.slice(1);
    return {
      name: data.title || name,
      image: data.image ?? `https://ddragon.leagueoflegends.com/cdn/15.1.1/img/champion/${ddragonId}.png`,
      raw: data,
      source: `Puppeteer · ${new URL(data.url).hostname}`,
    };
  });
}
