// services/webhook.js - Gửi webhook Discord và kiểm tra API key bằng so sánh constant-time
import crypto from 'node:crypto';
import axios from 'axios';
import { config } from '../utils/config.js';

export function validateApiKey(value) {
  if (!config.apiKey) return false;
  const provided = Buffer.from(String(value ?? ''));
  const expected = Buffer.from(config.apiKey);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

/** Gửi payload tới webhook; trả false nếu chưa cấu hình hoặc lỗi. */
export async function sendWebhook(payload) {
  if (!config.webhookUrl) return false;
  try {
    await axios.post(config.webhookUrl, payload, {
      timeout: 8000,
      family: 4,
      headers: { 'Content-Type': 'application/json' },
    });
    return true;
  } catch (error) {
    console.warn('[Webhook] Gửi thất bại:', error?.message ?? error);
    return false;
  }
}

export function announcementPayload({ title, description, fields = [], color = 0xfee75c }) {
  return {
    embeds: [{ title, description, color, fields, timestamp: new Date().toISOString() }],
  };
}
