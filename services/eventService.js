// services/eventService.js - Sự kiện lễ do admin mở: redeem riêng + quà có xác suất và pity
import crypto from 'node:crypto';
import { config, COLORS } from '../utils/config.js';
import * as users from './userStore.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = (length) => {
  let value = '';
  for (let index = 0; index < length; index++) value += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return value;
};

const GARENA = {
  key: 'garena50k',
  tier: '50k',
  message: 'Chúc mừng bạn đã trúng thẻ Garena 50k (cao nhất, tỷ lệ 0.6%, quay 10 lần mới ra)!',
};
const NONE = { key: 'none', tier: 'none', message: 'Chúc bạn may mắn lần sau 😁' };
const GIFTS_10K = [
  { key: 'card10k', tier: '10k', rate: config.giftRates.card10k, message: 'Chúc mừng bạn đã trúng thẻ cào 10k!' },
  { key: 'bank10k', tier: '10k', rate: config.giftRates.bank10k, message: 'Chúc mừng bạn đã trúng 10k tk (tỷ lệ 10%, quay 5 lần mới ra 😁😁)' },
  { key: 'nap10k', tier: '10k', rate: config.giftRates.nap10k, message: 'Chúc mừng bạn đã trúng thẻ nạp 10k (tỷ lệ 10%, quay 5 lần mới ra 😁😁)' },
  { key: 'garena50k', tier: '50k', rate: config.giftRates.garena50k, message: GARENA.message },
];

let active = null;

export function getEvent() {
  return active;
}

export function startEvent(name, startedBy, channelId) {
  active = {
    id: `${Date.now()}-${randomCode(4)}`,
    name: String(name ?? 'Ngày đặc biệt'),
    redeemCode: `REDEEM-${randomCode(6)}`,
    startedAt: new Date().toISOString(),
    startedBy,
    channelId,
  };
  return active;
}

export function endEvent() {
  const previous = active;
  active = null;
  return previous;
}

export function isValidRedeem(code) {
  return Boolean(active && String(code ?? '').trim().toUpperCase() === active.redeemCode);
}

export function alreadyChecked(user, event = active) {
  return Boolean(event && user?.lastCheckin?.[event.id]);
}

/** Quay quà: xác suất cấu hình + pity 5 lần (10k) và 10 lần (50k). */
export async function drawForUser(user, event = active) {
  if (!event) throw new Error('Hiện không có sự kiện nào đang mở.');

  return users.updateUser(user.code, (record) => {
    record.spins = (record.spins ?? 0) + 1;
    record.pity = record.pity ?? { card10k: 0, garena50k: 0 };
    record.pity.card10k += 1;
    record.pity.garena50k += 1;

    let gift = NONE;
    if (record.pity.garena50k >= config.pity50k) {
      gift = GARENA;
    } else if (record.pity.card10k >= config.pity10k) {
      gift = GIFTS_10K[crypto.randomInt(3)];
    } else {
      const roll = Math.random() * 100;
      let cumulative = 0;
      for (const item of GIFTS_10K) {
        cumulative += item.rate;
        if (roll < cumulative) {
          gift = item;
          break;
        }
      }
    }

    if (gift.tier === '10k') record.pity.card10k = 0;
    if (gift.tier === '50k') record.pity.garena50k = 0;

    record.gifts = record.gifts ?? [];
    record.gifts.push({ key: gift.key, message: gift.message, eventId: event.id, at: new Date().toISOString() });
    if (record.gifts.length > 100) record.gifts = record.gifts.slice(-100);
    record.lastCheckin = record.lastCheckin ?? {};
    record.lastCheckin[event.id] = new Date().toISOString();
    return gift;
  });
}

export function announcementEmbed(event) {
  return {
    embeds: [{
      title: `🎉 ${event.name}`,
      description: 'Xin chào toàn bộ ae nhé nay là ngày đặc biệt! Ở dưới có phần redeem, mã phải lấy riêng nha.',
      color: COLORS.warning,
      fields: [
        { name: '🎟️ Redeem', value: `\`${event.redeemCode}\``, inline: false },
        { name: '📩 Cách nhận', value: 'Nhắn riêng với BND: `/diemanh <mã redeem>` (chỉ áp dụng dịp Giáng sinh / Tết Dương lịch / Tết Âm lịch).', inline: false },
        { name: '🎁 Quà', value: 'Thẻ cào 10k / 10k tk / thẻ nạp 10k (mỗi loại 10%, quay 5 lần chắc ra 😁😁)\nThẻ Garena 50k: 0.6%, quay 10 lần chắc ra.', inline: false },
      ],
      timestamp: new Date().toISOString(),
    }],
  };
}
