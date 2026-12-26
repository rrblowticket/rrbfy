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

export type DistributedRateLimitOptions = {
  key: string;
  limit: number;
  windowSec: number;
  rpc?: (
    key: string,
    limit: number,
    windowSec: number,
  ) => Promise<{ allowed: boolean; retryAfterSec: number } | null>;
};

export async function checkDistributedRateLimit(
  opts: DistributedRateLimitOptions,
  fallbackLimiter: SlidingWindowRateLimiter,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfterSec: number; distributed: boolean }> {
  if (opts.rpc) {
    try {
      const res = await opts.rpc(opts.key, opts.limit, opts.windowSec);
      if (res) return { ...res, distributed: true };
    } catch {
      // Fall back to bounded in-memory limiter if distributed backend is unreachable.
    }
  }
  const local = fallbackLimiter.check(opts.key, opts.limit, opts.windowSec * 1000, now);
  return { ...local, distributed: false };
}

async function supabaseRateLimitRpc(
  key: string,
  limit: number,
  windowSec: number,
): Promise<{ allowed: boolean; retryAfterSec: number } | null> {
  const { createAdminClient, isAdminConfigured } = await import("@/lib/supabase/admin");
  if (!isAdminConfigured) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("rrbfy_rate_limit_hit", {
    p_key: key,
    p_limit: limit,
    p_window_sec: windowSec,
  });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const row = data[0] as { allowed?: boolean; retry_after_sec?: number };
  return {
    allowed: Boolean(row.allowed),
    retryAfterSec: Number(row.retry_after_sec ?? 0),
  };
}

export async function checkDistributedWebEventRateLimit(
  ip: string,
  configId: string,
  eventName: string,
  rpc: DistributedRateLimitOptions["rpc"] = supabaseRateLimitRpc,
): Promise<{ allowed: boolean; retryAfterSec: number; distributed: boolean }> {
  const safeIp = ip || "unknown";
  const minute = await checkDistributedRateLimit(
    { key: `min:${configId}:${safeIp}`, limit: 40, windowSec: 60, rpc },
    webEventRateLimiter,
  );
  if (!minute.allowed) return minute;

  return checkDistributedRateLimit(
    { key: `burst:${configId}:${safeIp}:${eventName}`, limit: 8, windowSec: 10, rpc },
    webEventRateLimiter,
  );
}

export async function checkDistributedCapiTestRateLimit(
  userId: string,
  rpc: DistributedRateLimitOptions["rpc"] = supabaseRateLimitRpc,
): Promise<{ allowed: boolean; retryAfterSec: number; distributed: boolean }> {
  return checkDistributedRateLimit(
    { key: `diag:${userId}`, limit: 15, windowSec: 60, rpc },
    capiTestRateLimiter,
  );
}
