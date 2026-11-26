export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function checkRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const existing = await db
    .prepare('SELECT count, window_end FROM rate_limits WHERE key = ?')
    .bind(key)
    .first<{ count: number; window_end: number }>();

  if (!existing || existing.window_end <= now) {
    const windowEnd = now + windowMs;
    await db
      .prepare(
        `INSERT INTO rate_limits (key, count, window_end)
         VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = 1, window_end = excluded.window_end`
      )
      .bind(key, windowEnd)
      .run();

    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.window_end - now) / 1000)),
    };
  }

  const nextCount = existing.count + 1;
  await db
    .prepare('UPDATE rate_limits SET count = ? WHERE key = ?')
    .bind(nextCount, key)
    .run();

  return {
    allowed: true,
    remaining: Math.max(0, limit - nextCount),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.window_end - now) / 1000)),
  };
}
