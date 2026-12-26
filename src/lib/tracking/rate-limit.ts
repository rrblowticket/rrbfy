type WindowBucket = {
  timestamps: number[];
};

const MAX_KEYS = 10_000;

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, WindowBucket>();

  private prune(now: number, maxWindowMs: number) {
    if (this.buckets.size < MAX_KEYS) return;
    for (const [k, v] of this.buckets.entries()) {
      const recent = v.timestamps.filter((t) => now - t < maxWindowMs);
      if (recent.length === 0) this.buckets.delete(k);
      else v.timestamps = recent;
    }
  }

  check(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now(),
  ): { allowed: boolean; retryAfterSec: number } {
    this.prune(now, windowMs);
    const existing = this.buckets.get(key);
    const recent = (existing?.timestamps ?? []).filter((t) => now - t < windowMs);

    if (recent.length >= limit) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      this.buckets.set(key, { timestamps: recent });
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    this.buckets.set(key, { timestamps: recent });
    return { allowed: true, retryAfterSec: 0 };
  }

  reset() {
    this.buckets.clear();
  }
}

export const webEventRateLimiter = new SlidingWindowRateLimiter();
export const capiTestRateLimiter = new SlidingWindowRateLimiter();

export function checkWebEventRateLimit(
  ip: string,
  configId: string,
  eventName: string,
  now = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const safeIp = ip || "unknown";
  const minute = webEventRateLimiter.check(
    `min:${configId}:${safeIp}`,
    40,
    60_000,
    now,
  );
  if (!minute.allowed) return minute;

  const burst = webEventRateLimiter.check(
    `burst:${configId}:${safeIp}:${eventName}`,
    8,
    10_000,
    now,
  );
  return burst;
}

export function checkCapiTestRateLimit(
  userId: string,
  now = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  return capiTestRateLimiter.check(`diag:${userId}`, 15, 60_000, now);
}
