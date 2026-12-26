import { createHash, randomBytes } from "node:crypto";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

export const TEST_SESSION_TTL_SEC = 15 * 60;
const OPAQUE_KEY_RE = /^rrbfy_ts_[a-f0-9]{32,64}$/i;

export type StoredTestSession = {
  id: string;
  userId: string;
  dashboardId: string;
  pixelConfigId: string;
  pixelId: string;
  targetOrigin: string;
  testEventCode: string;
  expiresAtMs: number;
  endedAtMs: number | null;
};

// Bounded fallback cache used ONLY when migration 014 (`pixel_test_sessions`) is not yet applied.
const fallbackSessions = new Map<string, StoredTestSession>();
const fallbackById = new Map<string, string>(); // id -> keyHash

export function hashTestSessionKey(opaqueKey: string): string {
  return createHash("sha256").update(opaqueKey).digest("hex");
}

export function generateOpaqueTestSessionKey(): string {
  return `rrbfy_ts_${randomBytes(24).toString("hex")}`;
}

export function isOpaqueTestSessionKey(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_KEY_RE.test(value.trim());
}

function pruneFallback(now = Date.now()) {
  if (fallbackSessions.size < 200) return;
  for (const [hash, s] of fallbackSessions.entries()) {
    if (s.expiresAtMs <= now || s.endedAtMs !== null) {
      fallbackSessions.delete(hash);
      fallbackById.delete(s.id);
    }
  }
}

export async function createServerTestSession(input: {
  userId: string;
  dashboardId: string;
  pixelConfigId: string;
  pixelId: string;
  targetOrigin: string;
  testEventCode: string;
  ttlSec?: number;
  nowMs?: number;
}): Promise<{
  sessionId: string;
  opaqueKey: string;
  expiresAt: string;
  expiresAtMs: number;
  durable: boolean;
}> {
  const nowMs = input.nowMs ?? Date.now();
  const ttlSec = Math.max(60, Math.min(30 * 60, input.ttlSec ?? TEST_SESSION_TTL_SEC));
  const expiresAtMs = nowMs + ttlSec * 1000;
  const expiresAt = new Date(expiresAtMs).toISOString();
  const opaqueKey = generateOpaqueTestSessionKey();
  const keyHash = hashTestSessionKey(opaqueKey);

  if (isAdminConfigured) {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("pixel_test_sessions")
        .insert({
          session_key_hash: keyHash,
          user_id: input.userId,
          dashboard_id: input.dashboardId,
          pixel_config_id: input.pixelConfigId,
          pixel_id: input.pixelId,
          target_origin: input.targetOrigin,
          test_event_code: input.testEventCode,
          expires_at: expiresAt,
        })
        .select("id")
        .single();

      if (!error && data?.id) {
        return {
          sessionId: String(data.id),
          opaqueKey,
          expiresAt,
          expiresAtMs,
          durable: true,
        };
      }
    } catch {
      // Fallback below when migration 014 is pending.
    }
  }

  pruneFallback(nowMs);
  const fallbackId = crypto.randomUUID();
  fallbackSessions.set(keyHash, {
    id: fallbackId,
    userId: input.userId,
    dashboardId: input.dashboardId,
    pixelConfigId: input.pixelConfigId,
    pixelId: input.pixelId,
    targetOrigin: input.targetOrigin,
    testEventCode: input.testEventCode,
    expiresAtMs,
    endedAtMs: null,
  });
  fallbackById.set(fallbackId, keyHash);

  return {
    sessionId: fallbackId,
    opaqueKey,
    expiresAt,
    expiresAtMs,
    durable: false,
  };
}

export type ResolveTestSessionResult =
  | { status: "valid"; session: StoredTestSession }
  | { status: "expired" | "ended" | "not_found" | "mismatch" };

export async function resolveServerTestSession(input: {
  opaqueKey: string;
  expectedConfigId: string;
  expectedOrigin: string;
  expectedUserId?: string | null;
  expectedDashboardId?: string | null;
  nowMs?: number;
}): Promise<ResolveTestSessionResult> {
  if (!isOpaqueTestSessionKey(input.opaqueKey)) {
    return { status: "not_found" };
  }
  const nowMs = input.nowMs ?? Date.now();
  const keyHash = hashTestSessionKey(input.opaqueKey.trim());
  let session: StoredTestSession | null = null;

  if (isAdminConfigured) {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("pixel_test_sessions")
        .select(
          "id,user_id,dashboard_id,pixel_config_id,pixel_id,target_origin,test_event_code,expires_at,ended_at",
        )
        .eq("session_key_hash", keyHash)
        .maybeSingle();

      if (!error && data) {
        session = {
          id: String(data.id),
          userId: String(data.user_id),
          dashboardId: String(data.dashboard_id),
          pixelConfigId: String(data.pixel_config_id),
          pixelId: String(data.pixel_id),
          targetOrigin: String(data.target_origin),
          testEventCode: String(data.test_event_code),
          expiresAtMs: Date.parse(String(data.expires_at)),
          endedAtMs: data.ended_at ? Date.parse(String(data.ended_at)) : null,
        };
      }
    } catch {
      // Fallback lookup below
    }
  }

  if (!session) {
    session = fallbackSessions.get(keyHash) ?? null;
  }

  if (!session) return { status: "not_found" };
  if (session.endedAtMs !== null) return { status: "ended" };
  if (!Number.isFinite(session.expiresAtMs) || session.expiresAtMs <= nowMs) {
    return { status: "expired" };
  }

  if (session.pixelConfigId !== input.expectedConfigId) {
    return { status: "mismatch" };
  }
  if (session.targetOrigin !== input.expectedOrigin) {
    return { status: "mismatch" };
  }
  if (input.expectedUserId && session.userId !== input.expectedUserId) {
    return { status: "mismatch" };
  }
  if (input.expectedDashboardId && session.dashboardId !== input.expectedDashboardId) {
    return { status: "mismatch" };
  }

  return { status: "valid", session };
}

export async function endServerTestSession(input: {
  sessionId: string;
  userId: string;
  dashboardId?: string | null;
}): Promise<{ ended: boolean }> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  let ended = false;

  if (isAdminConfigured) {
    try {
      const admin = createAdminClient();
      let q = admin
        .from("pixel_test_sessions")
        .update({ ended_at: nowIso })
        .eq("id", input.sessionId)
        .eq("user_id", input.userId);
      if (input.dashboardId) q = q.eq("dashboard_id", input.dashboardId);
      const { data, error } = await q.select("id");
      if (!error && Array.isArray(data) && data.length > 0) {
        ended = true;
      }
    } catch {
      // Fallback below
    }
  }

  const keyHash = fallbackById.get(input.sessionId);
  if (keyHash) {
    const s = fallbackSessions.get(keyHash);
    if (
      s &&
      s.userId === input.userId &&
      (!input.dashboardId || s.dashboardId === input.dashboardId)
    ) {
      s.endedAtMs = nowMs;
      ended = true;
    }
  }

  return { ended };
}

export function resetFallbackTestSessions() {
  fallbackSessions.clear();
  fallbackById.clear();
}
