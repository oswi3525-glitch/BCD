// services/scraper.js - Puppeteer STATELESS: launch -> lấy HTML -> close ngay trong finally
// Chỉ 1 browser tại một thời điểm (queue), chặn ảnh/CSS/font/media để tiết kiệm RAM 2GB.
import * as cheerio from 'cheerio';
import { config } from '../utils/config.js';
import { createQueue } from '../utils/lock.js';

const CACHE_TTL = 30 * 60 * 1000;
const queue = createQueue();
const memoryCache = new Map();

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function shortError(error) {
  const firstLine = String(error?.message ?? error).split('\n')[0];
  const sentence = firstLine.split(/\.\s/)[0];
  return (sentence.length < firstLine.length ? `${sentence}.` : sentence).slice(0, 140);
}

/** Tìm đoạn text ngay sau tiêu đề có chứa một trong các từ khóa. */
function sectionText($, keywords) {
  let result = '';
  $('h2, h3, h4, strong, b').each((_, heading) => {
    if (result) return;
    const title = $(heading).text().trim().toLowerCase();
    if (!keywords.some((keyword) => title.includes(keyword))) return;

    let node = $(heading).next();
    let depth = 0;
    while (node.length && depth < 3) {
      if (/^H[1-4]$/i.test(node.prop('tagName') ?? '')) return;
      const text = node.text().replace(/\s+/g, ' ').trim();
      if (text.length > 8) result = text;
      node = node.next();
      depth++;
    }
  });
  return result;
}

/** Phân tích HTML thành dữ liệu thô; cố gắng lấy cả khi web đổi cấu trúc. */
function parseHtml(html, url, keywords) {
  const $ = cheerio.load(html);

  const rawImage = $('meta[property="og:image"]').attr('content')
    ?? $('meta[name="twitter:image"]').attr('content')
    ?? $('img').first().attr('src')
    ?? null;
  let image = null;
  try {
    if (rawImage) image = new URL(rawImage, url).href;
  } catch {
    image = null;
  }

  let text = '';
  for (const selector of ['main', 'article', '[role="main"]', '#content', '.content', 'body']) {
    const candidate = $(selector).first().text().replace(/\s+/g, ' ').trim();
    if (candidate.length > text.length) text = candidate;
    if (text.length > 1500) break;
  }

  if (text.length < 150 || /captcha|access denied|just a moment/i.test(text.slice(0, 500))) {
    throw new Error('Trang trả về ít nội dung hoặc bị chặn (captcha/access denied).');
  }

  const sections = {};
  for (const keywordGroup of keywords) {
    const value = sectionText($, keywordGroup.match);
    if (value) sections[keywordGroup.name] = value;
  }

  return {
    title: $('meta[property="og:title"]').attr('content') ?? $('h1').first().text().trim() ?? '',
    image,
    text: text.slice(0, 2000),
    sections,
    url,
  };
}

/**
 * Mở một trang bằng Puppeteer, lấy dữ liệu thô, ĐÓNG BROWSER NGAY.
 * @param {string} url
 * @param {{ name: string, match: string[] }[]} keywords
 */
export function scrapePage(url, keywords = []) {
  return queue.run(async () => {
    let browser = null;
    try {
      const puppeteer = await import('puppeteer');
      try {
        browser = await puppeteer.launch({
          headless: 'new',
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--blink-settings=imagesEnabled=false',
            '--disable-gpu',
            '--disable-software-rasterizer',
            '--disable-extensions',
            '--no-first-run',
            '--disable-background-networking',
          ],
          timeout: config.scraperTimeout,
        });
      } catch (error) {
        throw new Error(`Không khởi động được Chromium: ${shortError(error)}`);
      }

      const page = await browser.newPage();
      page.setDefaultTimeout(config.scraperTimeout);
      await page.setUserAgent(USER_AGENT);
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        // Chặn tài nguyên nặng: phần lớn RAM của Chromium nằm ở đây
        if (['image', 'stylesheet', 'font', 'media'].includes(request.resourceType())) {
          request.abort().catch(() => {});
        } else {
          request.continue().catch(() => {});
        }
      });

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.scraperTimeout });
      const html = await page.content();
      return parseHtml(html, url, keywords);
    } finally {
      // Không bao giờ để browser chạy ngầm
      if (browser) await browser.close().catch(() => {});
    }
  });
}

/** Thử lần lượt các URL; cache kết quả thành công trong 30 phút. */
export async function scrapeFirstAvailable(cacheKey, urls, keywords) {
  const cached = memoryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value;

  let lastError = null;
  for (const url of urls) {
    try {
      const value = await scrapePage(url, keywords);
      if (memoryCache.size > 40) memoryCache.clear();
      memoryCache.set(cacheKey, { value, at: Date.now() });
      return value;
    } catch (error) {
      lastError = error;
      console.warn(`[Scraper] ${url} thất bại: ${shortError(error)}`);
      // Lỗi launch Chromium là lỗi chung, thử URL khác cũng vậy -> dừng sớm
      if (/Không khởi động được Chromium/.test(shortError(error))) break;
    }
  }
  throw new Error(`Không cào được dữ liệu: ${shortError(lastError ?? 'mạng lỗi')}`);
}
