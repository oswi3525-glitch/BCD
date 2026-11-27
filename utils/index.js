// utils/index.js - Các hàm tiện ích dùng chung (cooldown, chia tin nhắn, HTML, embed)
import { COLORS } from './config.js';

/** Trả về số giây còn phải đợi, 0 nếu được dùng lệnh. */
export function checkCooldown(store, key, seconds) {
  const now = Date.now();
  const until = store.get(key) ?? 0;
  if (until > now) return Math.ceil((until - now) / 1000);
  store.set(key, now + seconds * 1000);
  return 0;
}

/** Xóa các cooldown hết hạn để không rò rỉ bộ nhớ. */
export function pruneCooldowns(store) {
  const now = Date.now();
  for (const [key, until] of store) if (until <= now) store.delete(key);
}

/** Bỏ tag HTML đơn giản, không cần load DOM. */
export function stripHtml(input) {
  return String(input ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lấy URL ảnh đầu tiên trong chuỗi HTML. */
export function firstImageUrl(input) {
  const match = String(input ?? '').match(/<img[^>]+src=["']([^"']+)["']/i);
  return normalizeUrl(match?.[1] ?? null);
}

/** Chỉ cho phép http/https: tránh Discord từ chối attachment lạ. */
export function normalizeUrl(value) {
  const url = String(value ?? '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  return url;
}

/** Chia văn bản dài thành nhiều phần dưới 2000 ký tự (giữ nguyên dòng khi có thể). */
export function splitMessage(text, max = 1900) {
  const source = String(text ?? '');
  if (source.length <= max) return [source];

  const parts = [];
  let chunk = '';
  for (const line of source.split('\n')) {
    const candidate = chunk ? `${chunk}\n${line}` : line;
    if (candidate.length <= max) {
      chunk = candidate;
      continue;
    }
    if (chunk) parts.push(chunk);
    if (line.length <= max) {
      chunk = line;
    } else {
      for (let index = 0; index < line.length; index += max) parts.push(line.slice(index, index + max));
      chunk = '';
    }
  }
  if (chunk) parts.push(chunk);
  return parts;
}

/** Định dạng số kiểu Việt Nam, trả '—' khi giá trị không hợp lệ. */
export function fmtNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(number);
}

export function truncate(value, length = 180) {
  const text = String(value ?? '').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

export function embed({ title, description, color = COLORS.info, url, thumbnail, image, fields, footer }) {
  const data = { title, description, color, timestamp: new Date().toISOString() };
  if (url && normalizeUrl(url)) data.url = url;
  if (thumbnail && normalizeUrl(thumbnail)) data.thumbnail = { url: thumbnail };
  if (image && normalizeUrl(image)) data.image = { url: image };
  if (fields?.length) data.fields = fields.slice(0, 25);
  if (footer) data.footer = { text: footer };
  return data;
}

export const errorEmbed = (message) => embed({
  title: '❌ BND gặp lỗi',
  description: String(message ?? 'Thử lại sau nhé.'),
  color: COLORS.error,
});

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
