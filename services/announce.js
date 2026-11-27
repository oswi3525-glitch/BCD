// services/announce.js - Gửi thông báo sự kiện qua webhook và/hoặc kênh Discord
import { announcementEmbed } from './eventService.js';
import { sendWebhook } from './webhook.js';

export async function sendAnnouncement(ctx, event, fallbackChannel = null, extraContent = null) {
  const payload = announcementEmbed(event);
  if (extraContent) payload.content = String(extraContent).slice(0, 1500);
  const sentWebhook = await sendWebhook(payload);

  let sentChannel = false;
  try {
    const channel = fallbackChannel
      ?? (event.channelId ? await ctx.client.channels.fetch(event.channelId).catch(() => null) : null);
    if (channel?.isTextBased?.()) {
      await channel.send(payload);
      sentChannel = true;
    }
  } catch (error) {
    console.warn('[Announce] Gửi vào kênh thất bại:', error?.message ?? error);
  }

  return { sentWebhook, sentChannel };
}
