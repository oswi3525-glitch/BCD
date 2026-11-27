// services/news.js - RSS trực tiếp (VnExpress/Thanh Niên/Tuổi Trẻ), không spawn MCP server
import axios from 'axios';
import { XMLParser } from 'fast-xml-parser';
import { config } from '../utils/config.js';
import { firstImageUrl, stripHtml } from '../utils/index.js';
import * as cache from './cache.js';

const FEEDS = [
  { name: 'VnExpress', url: 'https://vnexpress.net/rss/tin-moi-nhat.rss' },
  { name: 'Thanh Niên', url: 'https://thanhnien.vn/rss/home.rss' },
  { name: 'Tuổi Trẻ', url: 'https://tuoitre.vn/rss/tin-moi-nhat.rss' },
];

const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });
const toArray = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);

export async function getNews(limit = 8) {
  return cache.wrap('news', String(limit), 5 * 60 * 1000, () => fetchNews(limit));
}

async function fetchNews(limit) {
  const jobs = FEEDS.map((feed) => fetchRss(feed));
  if (config.newsKey) jobs.push(fetchNewsApi(config.newsKey));
  const results = await Promise.allSettled(jobs);

  const articles = results
    .filter((result) => result.status === 'fulfilled')
    .flatMap((result) => result.value);
  if (!articles.length) throw new Error('Không lấy được tin từ bất kỳ nguồn nào.');

  // Bỏ trùng link rồi xen kẽ nguồn để /news không toàn một báo
  const seen = new Set();
  const unique = articles.filter((item) => {
    if (!item.link || seen.has(item.link)) return false;
    seen.add(item.link);
    return true;
  });

  const groups = [...new Set(unique.map((item) => item.source))]
    .map((source) => unique.filter((item) => item.source === source));

  const interleaved = [];
  for (let index = 0; index < Math.max(0, ...groups.map((group) => group.length)); index++) {
    for (const group of groups) if (group[index]) interleaved.push(group[index]);
  }
  return interleaved.slice(0, limit);
}

async function fetchRss(feed) {
  const response = await axios.get(feed.url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (BND Discord Bot)' },
    timeout: 10000,
    family: 4,
    responseType: 'text',
  });

  const parsed = parser.parse(response.data);
  const items = toArray(parsed?.rss?.channel?.item).slice(0, 10);

  return items.map((item) => ({
    title: String(item.title ?? '').trim(),
    link: String(item.link ?? '').trim(),
    description: stripHtml(item.description).slice(0, 180),
    thumbnail: firstImageUrl(item.description),
    source: feed.name,
    pubDate: item.pubDate ?? null,
  })).filter((item) => item.title && item.link);
}

async function fetchNewsApi(apiKey) {
  const response = await axios.get('https://newsapi.org/v2/top-headlines', {
    params: { country: 'vn', pageSize: 10, apiKey },
    timeout: 10000,
    family: 4,
  });
  return toArray(response.data?.articles).map((item) => ({
    title: item.title ?? '',
    link: item.url ?? '',
    description: String(item.description ?? '').slice(0, 180),
    thumbnail: item.urlToImage ?? null,
    source: item.source?.name ?? 'NewsAPI',
    pubDate: item.publishedAt ?? null,
  })).filter((item) => item.title && item.link);
}
