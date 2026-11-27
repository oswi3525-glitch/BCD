// services/summarize.js - Đưa dữ liệu thô vừa cào được cho model local diễn đạt lại ngắn gọn
const LABELS = {
  kyNang: 'Kỹ năng', ngoc: 'Bảng ngọc', trangBi: 'Trang bị', khacChe: 'Khắc chế',
  runes: 'Bảng ngọc', build: 'Trang bị', counters: 'Khắc chế', skills: 'Kỹ năng',
};

function fallbackText(data) {
  const parts = Object.entries(data.sections ?? {})
    .slice(0, 4)
    .map(([key, value]) => `${LABELS[key] ?? key}: ${String(value).slice(0, 220)}`);
  return parts.length
    ? `${parts.join('\n')}\n\nXem chi tiết: ${data.url}`
    : `Không trích xuất được phần rõ ràng. Xem chi tiết: ${data.url}`;
}

/**
 * @param {object} ctx Context từ bot.js (có ctx.ai)
 * @param {{ game: string, name: string, data: object, userId?: string }} options
 */
export async function summarizeWithAi(ctx, { game, name, data, userId }) {
  const fallback = fallbackText(data);
  if (!ctx.ai?.isReady()) {
    return { text: fallback, viaAi: false, reason: 'Model local chưa sẵn sàng' };
  }

  const sections = Object.entries(data.sections ?? {})
    .map(([key, value]) => `${LABELS[key] ?? key}: ${String(value).slice(0, 300)}`)
    .join('\n');
  // Giới hạn để vừa context 2048 token của model local
  const raw = `Nội dung trang:\n${String(data.text ?? '').slice(0, 1800)}\n${sections}`.slice(0, 2900);

  const prompt =
    `Dựa vào dữ liệu thô sau về tướng ${name} trong ${game}, hãy tóm tắt bằng tiếng Việt ` +
    `dưới 100 từ gồm: kỹ năng, bảng ngọc, trang bị, tướng khắc chế. ` +
    `Không bịa thêm thông tin; phần nào thiếu thì nói là chưa rõ. ` +
    `Thêm dòng cuối "Ảnh: <url>" nếu có URL ảnh.\n\n${raw}\nẢnh: ${data.image ?? 'không có'}`;

  try {
    const text = await ctx.ai.ask(prompt, `${game}:${userId ?? 'default'}`, { cacheTTL: 0 });
    return { text: text || fallback, viaAi: true };
  } catch (error) {
    console.warn('[Summary] Model thất bại, dùng dữ liệu thô:', error?.message ?? error);
    return { text: fallback, viaAi: false, reason: error?.message ?? error };
  }
}
