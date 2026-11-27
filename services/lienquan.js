// services/lienquan.js - Liên Quân: cào web bằng Puppeteer stateless (không dùng JSON tĩnh)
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

export async function getLienQuanHero(query) {
  const name = String(query ?? '').trim();
  if (!name) throw new Error('Bạn chưa nhập tên tướng.');

  return cache.wrap('lienquan-scrape', name.toLowerCase(), 30 * 60 * 1000, async () => {
    const slug = slugify(name);
    const urls = [
      `https://arenaofvalor.fandom.com/vi/wiki/${encodeURIComponent(slug)}`,
      `https://lienquan.fandom.com/vi/wiki/${encodeURIComponent(slug)}`,
      `https://lienquan.garena.vn/?s=${encodeURIComponent(name)}`,
    ];

    const data = await scrapeFirstAvailable(`lq:${slug}`, urls, [
      { name: 'kyNang', match: ['kỹ năng', 'skill', 'chiêu'] },
      { name: 'ngoc', match: ['bảng ngọc', 'ngọc', 'arcana'] },
      { name: 'trangBi', match: ['trang bị', 'build', 'item'] },
      { name: 'khacChe', match: ['khắc chế', 'counter', 'đối đầu'] },
    ]);

    return {
      name: data.title || name,
      image: data.image,
      raw: data,
      source: `Puppeteer · ${new URL(data.url).hostname}`,
    };
  });
}
