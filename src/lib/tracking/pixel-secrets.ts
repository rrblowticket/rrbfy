import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

export type PerPixelCredentialEntry = {
  pixel_id: string;
  access_token: string;
};

export type PixelSecretRecord = {
  pixelConfigId: string;
  sharedAccessToken: string | null;
  pixelCredentials: PerPixelCredentialEntry[];
  updatedAt?: string | null;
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
 * Server-only secret loader backed by `pixel_secrets` (service_role only,
 * inaccessible from Supabase Data API).
 *
 * Legacy fallback to `pixels_config` columns runs ONLY when migration 014
 * (`pixel_secrets` table) does not exist yet — never resurrecting a revoked
 * token after `pixel_secrets` is active.
 */
export async function loadPixelSecretsForConfigIds(
  configIds: string[],
  expectedUserId?: string,
): Promise<Map<string, PixelSecretRecord>> {
  const result = new Map<string, PixelSecretRecord>();
  if (configIds.length === 0 || !isAdminConfigured) return result;

  const admin = createAdminClient();
  let secretsTableMissing = false;

  try {
    let q = admin
      .from("pixel_secrets")
      .select("pixel_config_id,shared_access_token,pixel_credentials,updated_at")
      .in("pixel_config_id", configIds);
    if (expectedUserId) q = q.eq("user_id", expectedUserId);
    const { data, error } = await q;

    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") {
        secretsTableMissing = true;
      } else {
        console.warn("[rrbfy secrets] load_failed", error.code);
        return result;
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
          updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
        });
      }
      // Once `pixel_secrets` exists, treat absent rows strictly as "no secret configured"
      // so revoked tokens are never resurrected from legacy columns.
      return result;
    }
  } catch {
    console.warn("[rrbfy secrets] load_exception");
    return result;
  }

  // Strictly pre-014 compatibility when `pixel_secrets` table does not exist yet.
  if (secretsTableMissing) {
    try {
      let q = admin
        .from("pixels_config")
        .select("id,access_token,pixel_credentials")
        .in("id", configIds);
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
        let q2 = admin
          .from("pixels_config")
          .select("id,access_token")
          .in("id", configIds);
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

export type SavePixelSecretsResult = {
  saved: boolean;
  savedToSecretsTable: boolean;
  mode: "pixel_secrets" | "failed";
  errorCode?: string;
};

/**
 * Persists (or revokes) pixel secrets into `pixel_secrets` (service_role only).
 * Never silently reports success when persistence fails.
 */
export async function savePixelSecrets(
  input: {
    pixelConfigId: string;
    userId: string;
    sharedAccessToken: string | null;
    pixelCredentials: PerPixelCredentialEntry[];
  },
  writer?: (payload: {
    pixel_config_id: string;
    user_id: string;
    shared_access_token: string | null;
    pixel_credentials: PerPixelCredentialEntry[];
    updated_at: string;
  }) => Promise<{ error: { code?: string } | null }>,
): Promise<SavePixelSecretsResult> {
  const payload = {
    pixel_config_id: input.pixelConfigId,
    user_id: input.userId,
    shared_access_token: input.sharedAccessToken,
    pixel_credentials: input.pixelCredentials,
    updated_at: new Date().toISOString(),
  };

  try {
    if (writer) {
      const { error } = await writer(payload);
      if (!error) {
        return { saved: true, savedToSecretsTable: true, mode: "pixel_secrets" };
      }
      return {
        saved: false,
        savedToSecretsTable: false,
        mode: "failed",
        errorCode: error.code ?? "write_error",
      };
    }

    if (!isAdminConfigured) {
      return {
        saved: false,
        savedToSecretsTable: false,
        mode: "failed",
        errorCode: "admin_not_configured",
      };
    }

    const admin = createAdminClient();
    const { error } = await admin
      .from("pixel_secrets")
      .upsert(payload, { onConflict: "pixel_config_id" });
    if (!error) {
      return { saved: true, savedToSecretsTable: true, mode: "pixel_secrets" };
    }
    console.warn("[rrbfy secrets] save_failed", error.code);
    return {
      saved: false,
      savedToSecretsTable: false,
      mode: "failed",
      errorCode: error.code ?? "write_error",
    };
  } catch {
    console.warn("[rrbfy secrets] save_exception");
    return {
      saved: false,
      savedToSecretsTable: false,
      mode: "failed",
      errorCode: "exception",
    };
  }
}
