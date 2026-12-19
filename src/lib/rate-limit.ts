/** Простой in-memory rate limiter (sliding window). Для нескольких инстансов замените на Redis. */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    buckets.set(key, arr);
    return false;
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 50_000) for (const k of buckets.keys()) { buckets.delete(k); if (buckets.size < 40_000) break; }
  return true;
}
