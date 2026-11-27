// services/metrics.js - Đo hiệu năng: số lệnh, thời gian xử lý, RAM, uptime
const startedAt = Date.now();
const counts = new Map();
const totals = new Map();
const maximums = new Map();

export function record(name, durationMs = 0) {
  const key = String(name ?? 'unknown');
  counts.set(key, (counts.get(key) ?? 0) + 1);
  totals.set(key, (totals.get(key) ?? 0) + Math.max(0, durationMs));
  maximums.set(key, Math.max(maximums.get(key) ?? 0, Math.max(0, durationMs)));
}

export function snapshot() {
  const memory = process.memoryUsage();
  const operations = [...counts.entries()].map(([name, count]) => ({
    name,
    count,
    avgMs: Math.round(((totals.get(name) ?? 0) / count) * 10) / 10,
    maxMs: Math.round(maximums.get(name) ?? 0),
  }));

  return {
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    rssMB: Math.round(memory.rss / 1048576),
    heapMB: Math.round(memory.heapUsed / 1048576),
    node: process.version,
    operations,
  };
}
