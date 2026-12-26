import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

export type PerPixelCredentialEntry = {
  pixel_id: string;
  access_token: string;
};

export type PixelSecretRecord = {
  pixelConfigId: string;
  sharedAccessToken: string | null;
  pixelCredentials: PerPixelCredentialEntry[];
};

const PIXEL_ID_RE = /^\d{5,32}$/;

export function normalizePerPixelCredentials(raw: unknown): PerPixelCredentialEntry[] {
  if (!Array.isArray(raw)) return [];
  const dedup = new Map<string, string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { pixel_id?: unknown; access_token?: unknown };
    const pid = typeof rec.pixel_id === "string" ? rec.pixel_id.trim() : "";
    const tok = typeof rec.access_token === "string" ? rec.access_token.trim() : "";
    if (PIXEL_ID_RE.test(pid) && tok) {
      dedup.set(pid, tok);
    }
  }
  return Array.from(dedup.entries()).map(([pixel_id, access_token]) => ({
    pixel_id,
    access_token,
  }));
}

export function maskSecretToken(tok: string | null | undefined): string | null {
  if (!tok || !tok.trim()) return null;
  const s = tok.trim();
  if (s.length <= 10) return "••••";
  return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

/**
 * Server-only secret loader. Reads from `pixel_secrets` (service_role only,
 * inaccessible from Supabase Data API) and falls back to legacy `pixels_config`
 * columns only if migration 014 has not yet been applied.
 *
 * Caller MUST verify user ownership before calling when serving authenticated routes.
 */
export async function loadPixelSecretsForConfigIds(
  configIds: string[],
  expectedUserId?: string,
): Promise<Map<string, PixelSecretRecord>> {
  const result = new Map<string, PixelSecretRecord>();
  if (configIds.length === 0 || !isAdminConfigured) return result;

  const admin = createAdminClient();
  let secretsTableAvailable = true;

  try {
    let q = admin
      .from("pixel_secrets")
      .select("pixel_config_id,shared_access_token,pixel_credentials")
      .in("pixel_config_id", configIds);
    if (expectedUserId) q = q.eq("user_id", expectedUserId);
    const { data, error } = await q;

    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") {
        secretsTableAvailable = false;
      }
    } else if (Array.isArray(data)) {
      for (const row of data) {
        const cid = String(row.pixel_config_id ?? "");
        if (!cid) continue;
        result.set(cid, {
          pixelConfigId: cid,
          sharedAccessToken:
            typeof row.shared_access_token === "string" && row.shared_access_token.trim()
              ? row.shared_access_token.trim()
              : null,
          pixelCredentials: normalizePerPixelCredentials(row.pixel_credentials),
        });
      }
    }
  } catch {
    secretsTableAvailable = false;
  }

  // Fallback for pre-014 rows or rows not yet backfilled into `pixel_secrets`
  const missingIds = secretsTableAvailable
    ? configIds.filter((id) => !result.has(id))
    : configIds;

  if (missingIds.length > 0) {
    try {
      let q = admin
        .from("pixels_config")
        .select("id,access_token,pixel_credentials")
        .in("id", missingIds);
      if (expectedUserId) q = q.eq("user_id", expectedUserId);
      const { data, error } = await q;
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const cid = String(row.id ?? "");
          if (!cid) continue;
          result.set(cid, {
            pixelConfigId: cid,
            sharedAccessToken:
              typeof row.access_token === "string" && row.access_token.trim()
                ? row.access_token.trim()
                : null,
            pixelCredentials: normalizePerPixelCredentials(row.pixel_credentials),
          });
        }
      } else if (error && (error.code === "42703" || error.code === "PGRST204")) {
        // Pre-013 schema without pixel_credentials column
        let q2 = admin
          .from("pixels_config")
          .select("id,access_token")
          .in("id", missingIds);
        if (expectedUserId) q2 = q2.eq("user_id", expectedUserId);
        const { data: legacyData } = await q2;
        if (Array.isArray(legacyData)) {
          for (const row of legacyData) {
            const cid = String(row.id ?? "");
            if (!cid) continue;
            result.set(cid, {
              pixelConfigId: cid,
              sharedAccessToken:
                typeof row.access_token === "string" && row.access_token.trim()
                  ? row.access_token.trim()
                  : null,
              pixelCredentials: [],
            });
          }
        }
      }
    } catch {
      // Fail safe: return empty secret for unresolvable rows
    }
  }

  return result;
}

export async function loadPixelSecrets(
  configId: string,
  expectedUserId?: string,
): Promise<PixelSecretRecord> {
  const map = await loadPixelSecretsForConfigIds([configId], expectedUserId);
  return (
    map.get(configId) ?? {
      pixelConfigId: configId,
      sharedAccessToken: null,
      pixelCredentials: [],
    }
  );
}

/**
 * Persists pixel secrets into `pixel_secrets` (service_role only).
 * Falls back gracefully when migration 014 is not yet applied.
 */
export async function savePixelSecrets(input: {
  pixelConfigId: string;
  userId: string;
  sharedAccessToken: string | null;
  pixelCredentials: PerPixelCredentialEntry[];
}): Promise<{ savedToSecretsTable: boolean }> {
  if (!isAdminConfigured) return { savedToSecretsTable: false };
  const admin = createAdminClient();
  try {
    const { error } = await admin.from("pixel_secrets").upsert(
      {
        pixel_config_id: input.pixelConfigId,
        user_id: input.userId,
        shared_access_token: input.sharedAccessToken,
        pixel_credentials: input.pixelCredentials,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "pixel_config_id" },
    );
    if (!error) return { savedToSecretsTable: true };
  } catch {
    // Graceful pre-014 fallback
  }
  return { savedToSecretsTable: false };
}
