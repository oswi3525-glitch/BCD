// utils/rateLimit.js - Sliding window chống spam: mỗi user tối đa N request / cửa sổ
export function createRateLimiter() {
  const hits = new Map();

  /** Trả về số giây phải đợi; 0 nếu được phép. */
  function hit(key, max, windowMs) {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);

    if (recent.length >= max) {
      hits.set(key, recent);
      return Math.ceil((recent[0] + windowMs - now) / 1000);
    }

    recent.push(now);
    hits.set(key, recent);
    return 0;
  }

  function prune() {
    const now = Date.now();
    for (const [key, times] of hits) {
      const recent = times.filter((time) => now - time < 60000);
      if (recent.length) hits.set(key, recent);
      else hits.delete(key);
    }
  }

  return { hit, prune, get size() { return hits.size; } };
}
