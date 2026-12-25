import type { SupabaseClient } from "@supabase/supabase-js";
import { extractTestShortId } from "@/lib/tracking/sck";
import { normalizePayload, type NormalizedOrder } from "@/lib/webhooks/normalize";
import {
  loadOrderRoutingContext,
  resolveOrderDashboardId,
  type RoutableOrderLike,
} from "@/lib/data/order-routing";

const HOTMART_OAUTH_URL = "https://api-sec-vlc.hotmart.com/security/oauth/token";
const HOTMART_HISTORY_URL =
  "https://developers.hotmart.com/payments/api/v1/sales/history";
const HOTMART_COMMISSIONS_URL =
  "https://developers.hotmart.com/payments/api/v1/sales/commissions";

const HISTORY_STATUSES = [
  "WAITING_PAYMENT",
  "PRINTED_BILLET",
  "APPROVED",
  "COMPLETE",
  "UNDER_ANALISYS",
  "PROCESSING_TRANSACTION",
  "DELAYED",
  "REFUNDED",
  "PROTESTED",
  "CHARGEBACK",
  "CANCELLED",
  "EXPIRED",
] as const;

const COMMISSION_STATUSES = [
  "APPROVED",
  "COMPLETE",
  "WAITING_PAYMENT",
  "PRINTED_BILLET",
] as const;

const tokenCache = new Map<
  string,
  { token: string; expiresAt: number; expiresInSec: number; scopes: string | null }
>();
const syncCooldown = new Map<string, number>();

export type HotmartSyncResult = {
  connected: boolean;
  synced: number;
  validatedTests: number;
  error: string | null;
};

export type HotmartChannelHealth = {
  api: {
    status: "healthy" | "auth_error" | "missing_credentials" | "rate_limited" | "error";
    httpStatus: number | null;
    messagePtBr: string;
    rawErrorCode: string | null;
    scopes: string | null;
    tokenExpiresInSec: number | null;
  };
  webhook: {
    status: "healthy" | "stale" | "no_events" | "unconfigured";
    activeWebhooksCount: number;
    lastEventAt: string | null;
    processedCount: number;
    failedCount: number;
  };
  coverage: {
    hasReliableCoverage: boolean;
    earliestOrderAt: string | null;
    latestOrderAt: string | null;
    lastValidSyncAt: string | null;
    isStale: boolean;
    summaryPtBr: string;
  };
};

type HotmartCred = {
  clientId: string;
  clientSecret: string;
  hottok?: string | null;
  dashboardId: string | null;
};

type HotmartSalesItem = {
  product?: Record<string, unknown>;
  buyer?: Record<string, unknown>;
  producer?: Record<string, unknown>;
  purchase?: Record<string, unknown>;
};

export type HotmartAuthCandidate = {
  clientId: string;
  clientSecret: string;
  basic: string;
  source:
    | "standard"
    | "swapped"
    | "secret_as_basic"
    | "id_as_basic"
    | "hottok_as_basic";
};

function decodeBasicPair(raw: string): { id: string; secret: string; basic: string } | null {
  const unquoted = raw.trim().replace(/^["']+|["']+$/g, "");
  const withoutPrefix = unquoted.replace(/^basic\s+/i, "").replace(/\s+/g, "");
  if (!withoutPrefix || withoutPrefix.length < 12) return null;
  if (!/^[A-Za-z0-9+/=_-]+$/.test(withoutPrefix)) return null;
  const standardB64 = withoutPrefix.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (standardB64.length % 4)) % 4;
  const padded = `${standardB64}${"=".repeat(padLen)}`;
  try {
    const decoded = Buffer.from(padded, "base64").toString("utf8");
    const sep = decoded.indexOf(":");
    if (sep <= 0) return null;
    const id = decoded.slice(0, sep).trim();
    const secret = decoded.slice(sep + 1).trim();
    if (id.length < 4 || secret.length < 4) return null;
    if (!/^[!-~]+$/.test(id) || !/^[!-~]+$/.test(secret)) return null;
    return {
      id,
      secret,
      basic: Buffer.from(`${id}:${secret}`).toString("base64"),
    };
  } catch {
    return null;
  }
}

export function resolveHotmartBasicCandidates(
  clientId: string,
  clientSecret: string,
  hottok?: string | null,
): HotmartAuthCandidate[] {
  const id = clientId.trim().replace(/^["']+|["']+$/g, "");
  const secret = clientSecret.trim().replace(/^["']+|["']+$/g, "");
  const candidates: HotmartAuthCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (c: HotmartAuthCandidate) => {
    const k = `${c.clientId}:${c.clientSecret}:${c.basic}`;
    if (!seen.has(k)) {
      seen.add(k);
      candidates.push(c);
    }
  };

  if (secret) {
    const parsedFromSecret = decodeBasicPair(secret);
    if (parsedFromSecret) {
      pushCandidate({
        clientId: parsedFromSecret.id,
        clientSecret: parsedFromSecret.secret,
        basic: parsedFromSecret.basic,
        source: "secret_as_basic",
      });
    }
  }

  if (id) {
    const parsedFromId = decodeBasicPair(id);
    if (parsedFromId) {
      pushCandidate({
        clientId: parsedFromId.id,
        clientSecret: parsedFromId.secret,
        basic: parsedFromId.basic,
        source: "id_as_basic",
      });
    }
  }

  if (hottok) {
    const parsedFromHottok = decodeBasicPair(hottok);
    if (parsedFromHottok) {
      pushCandidate({
        clientId: parsedFromHottok.id,
        clientSecret: parsedFromHottok.secret,
        basic: parsedFromHottok.basic,
        source: "hottok_as_basic",
      });
    }
  }

  if (
    id &&
    secret &&
    !id.toLowerCase().startsWith("basic ") &&
    !secret.toLowerCase().startsWith("basic ")
  ) {
    pushCandidate({
      clientId: id,
      clientSecret: secret,
      basic: Buffer.from(`${id}:${secret}`).toString("base64"),
      source: "standard",
    });

    if (id !== secret) {
      pushCandidate({
        clientId: secret,
        clientSecret: id,
        basic: Buffer.from(`${secret}:${id}`).toString("base64"),
        source: "swapped",
      });
    }
  }

  return candidates;
}

class HotmartOAuthError extends Error {
  httpStatus: number;
  rawCode: string | null;
  constructor(message: string, httpStatus: number, rawCode: string | null) {
    super(message);
    this.httpStatus = httpStatus;
    this.rawCode = rawCode;
  }
}

async function getHotmartAccessTokenWithMeta(
  clientId: string,
  clientSecret: string,
  hottok?: string | null,
): Promise<{
  token: string;
  expiresInSec: number;
  scopes: string | null;
  resolvedClientId: string;
  resolvedClientSecret: string;
}> {
  const cacheKey = `${clientId.trim()}:${clientSecret.trim()}:${(hottok ?? "").trim()}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      token: cached.token,
      expiresInSec: cached.expiresInSec,
      scopes: cached.scopes,
      resolvedClientId: clientId.trim(),
      resolvedClientSecret: clientSecret.trim(),
    };
  }

  const candidates = resolveHotmartBasicCandidates(clientId, clientSecret, hottok);
  let lastErr: HotmartOAuthError | null = null;

  for (const cand of candidates) {
    const attemptUrls = [
      (() => {
        const u = new URL(HOTMART_OAUTH_URL);
        u.searchParams.set("grant_type", "client_credentials");
        u.searchParams.set("client_id", cand.clientId);
        u.searchParams.set("client_secret", cand.clientSecret);
        return u.toString();
      })(),
      (() => {
        const u = new URL(HOTMART_OAUTH_URL);
        u.searchParams.set("grant_type", "client_credentials");
        return u.toString();
      })(),
    ];

    let shouldStop = false;
    for (const targetUrl of attemptUrls) {
      const res = await fetch(targetUrl, {
        method: "POST",
        headers: {
          Authorization: `Basic ${cand.basic}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });

      const json = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        scope?: string;
        error_description?: string;
        error?: string;
      };

      if (res.ok && json.access_token) {
        const expiresInSec = Number(json.expires_in ?? 3600);
        const ttlMs = Math.max(60_000, (expiresInSec - 60) * 1000);
        const scopes = json.scope ?? null;
        tokenCache.set(cacheKey, {
          token: json.access_token,
          expiresAt: Date.now() + ttlMs,
          expiresInSec,
          scopes,
        });
        return {
          token: json.access_token,
          expiresInSec,
          scopes,
          resolvedClientId: cand.clientId,
          resolvedClientSecret: cand.clientSecret,
        };
      }

      lastErr = new HotmartOAuthError(
        json.error_description || json.error || `Erro OAuth Hotmart (${res.status})`,
        res.status,
        json.error ?? null,
      );

      if (res.status !== 401 && res.status !== 400) {
        shouldStop = true;
        break;
      }
    }

    if (shouldStop) break;
  }

  throw (
    lastErr ??
    new HotmartOAuthError("Credenciais OAuth da Hotmart ausentes.", 401, "missing_credentials")
  );
}

export async function verifyHotmartCredentialsLive(
  clientId: string,
  clientSecret: string,
  hottok?: string | null,
): Promise<{
  ok: boolean;
  httpStatus: number | null;
  messagePtBr: string;
  resolvedClientId: string | null;
  resolvedClientSecret: string | null;
}> {
  const candidates = resolveHotmartBasicCandidates(clientId, clientSecret, hottok);
  if (candidates.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      messagePtBr:
        "Informe Client ID e Client Secret (ou cole o token Basic da API Hotmart).",
      resolvedClientId: null,
      resolvedClientSecret: null,
    };
  }

  tokenCache.delete(`${clientId.trim()}:${clientSecret.trim()}:${(hottok ?? "").trim()}`);

  try {
    const tokenMeta = await getHotmartAccessTokenWithMeta(clientId, clientSecret, hottok);
    const testUrl = new URL(HOTMART_HISTORY_URL);
    const now = Date.now();
    testUrl.searchParams.set("start_date", String(now - 7 * 86_400_000));
    testUrl.searchParams.set("end_date", String(now));
    testUrl.searchParams.set("max_results", "1");

    const probeRes = await fetch(testUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${tokenMeta.token}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });

    if (probeRes.ok || probeRes.status === 204) {
      return {
        ok: true,
        httpStatus: probeRes.status,
        messagePtBr: "Conexão com a API Hotmart validada com sucesso.",
        resolvedClientId: tokenMeta.resolvedClientId,
        resolvedClientSecret: tokenMeta.resolvedClientSecret,
      };
    }

    if (probeRes.status === 401 || probeRes.status === 403) {
      return {
        ok: false,
        httpStatus: probeRes.status,
        messagePtBr:
          "Token emitido sem permissão de leitura em Vendas (401/403). Gere novas credenciais de Produção do tipo API Hotmart em Hotmart → Ferramentas → Credenciais Hotmart.",
        resolvedClientId: null,
        resolvedClientSecret: null,
      };
    }

    return {
      ok: false,
      httpStatus: probeRes.status,
      messagePtBr: `A API da Hotmart respondeu HTTP ${probeRes.status} ao consultar histórico.`,
      resolvedClientId: null,
      resolvedClientSecret: null,
    };
  } catch (e) {
    if (e instanceof HotmartOAuthError) {
      const isFullAuth = e.message.toLowerCase().includes("full authentication");
      return {
        ok: false,
        httpStatus: e.httpStatus,
        messagePtBr: isFullAuth
          ? 'A Hotmart recusou essas credenciais de API ("Full authentication is required"). Use Client ID, Client Secret ou Basic de Produção gerados em Hotmart → Ferramentas → Credenciais Hotmart → API Hotmart (não use Sandbox nem Webhook/Hottok).'
          : e.message,
        resolvedClientId: null,
        resolvedClientSecret: null,
      };
    }
    return {
      ok: false,
      httpStatus: null,
      messagePtBr:
        e instanceof Error
          ? e.message
          : "Falha de rede ao testar as credenciais na Hotmart.",
      resolvedClientId: null,
      resolvedClientSecret: null,
    };
  }
}

async function getHotmartAccessToken(
  clientId: string,
  clientSecret: string,
  hottok?: string | null,
): Promise<string> {
  const res = await getHotmartAccessTokenWithMeta(clientId, clientSecret, hottok);
  return res.token;
}

async function fetchHotmartHistoryByStatus(
  accessToken: string,
  startMs: number,
  endMs: number,
  transactionStatus?: string,
): Promise<{ items: HotmartSalesItem[]; authFailed: boolean }> {
  const items: HotmartSalesItem[] = [];
  let pageToken: string | null = null;
  let pages = 0;

  while (pages < 3) {
    pages += 1;
    const url = new URL(HOTMART_HISTORY_URL);
    url.searchParams.set("start_date", String(startMs));
    url.searchParams.set("end_date", String(endMs));
    url.searchParams.set("max_results", "100");
    if (transactionStatus) {
      url.searchParams.set("transaction_status", transactionStatus);
    }
    if (pageToken) {
      url.searchParams.set("page_token", pageToken);
    }

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (res.status === 204 || res.status === 404) break;
    if (res.status === 401 || res.status === 403) {
      return { items, authFailed: true };
    }
    if (!res.ok) break;

    const json = (await res.json().catch(() => ({}))) as {
      items?: HotmartSalesItem[];
      page_info?: { next_page_token?: string };
    };

    if (Array.isArray(json.items) && json.items.length > 0) {
      items.push(...json.items);
    }
    pageToken = json.page_info?.next_page_token ?? null;
    if (!pageToken) break;
  }

  return { items, authFailed: false };
}

async function fetchHotmartCommissions(
  accessToken: string,
  startMs: number,
  endMs: number,
): Promise<Map<string, number>> {
  const map = new Map<string, number>();

  for (const status of COMMISSION_STATUSES) {
    let pageToken: string | null = null;
    let pages = 0;

    while (pages < 2) {
      pages += 1;
      const url = new URL(HOTMART_COMMISSIONS_URL);
      url.searchParams.set("start_date", String(startMs));
      url.searchParams.set("end_date", String(endMs));
      url.searchParams.set("transaction_status", status);
      url.searchParams.set("max_results", "100");
      if (pageToken) {
        url.searchParams.set("page_token", pageToken);
      }

      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);

      if (!res || !res.ok) break;

      const json = (await res.json().catch(() => ({}))) as {
        items?: {
          transaction?: string;
          commissions?: {
            source?: string;
            commission?: { value?: number };
            value?: number;
          }[];
        }[];
        page_info?: { next_page_token?: string };
      };

      for (const row of json.items ?? []) {
        const tx = row.transaction ? String(row.transaction).trim() : "";
        if (!tx || !Array.isArray(row.commissions)) continue;
        const pick = (src: string) =>
          row.commissions?.find(
            (c) => String(c?.source ?? "").toUpperCase() === src,
          );
        const comm =
          pick("PRODUCER") ??
          pick("COPRODUCER") ??
          pick("CO_PRODUCER") ??
          pick("AFFILIATE");
        const val = Number(comm?.commission?.value ?? comm?.value);
        if (Number.isFinite(val) && val >= 0) {
          map.set(tx, val);
        }
      }

      pageToken = json.page_info?.next_page_token ?? null;
      if (!pageToken) break;
    }
  }

  return map;
}

function toMsBounds(opts?: {
  since?: string;
  until?: string;
  daysBack?: number;
}): { startMs: number; endMs: number } {
  const now = Date.now();
  const daysBack = opts?.daysBack ?? 14;
  let startMs = now - daysBack * 86_400_000;
  let endMs = now + 60_000;

  if (opts?.since && /^\d{4}-\d{2}-\d{2}$/.test(opts.since)) {
    const parsedSince = Date.parse(`${opts.since}T00:00:00-03:00`);
    if (Number.isFinite(parsedSince)) startMs = parsedSince;
  }
  if (opts?.until && /^\d{4}-\d{2}-\d{2}$/.test(opts.until)) {
    const parsedUntil = Date.parse(`${opts.until}T23:59:59.999-03:00`);
    if (Number.isFinite(parsedUntil)) {
      endMs = Math.min(parsedUntil, now + 60_000);
    }
  }
  if (startMs > endMs) {
    startMs = endMs - daysBack * 86_400_000;
  }
  return { startMs, endMs };
}

export async function syncHotmartSalesForUser(
  supabase: SupabaseClient,
  userId: string,
  opts?: {
    since?: string;
    until?: string;
    daysBack?: number;
    throttleMs?: number;
    force?: boolean;
  },
): Promise<HotmartSyncResult> {
  if (!opts?.force && opts?.throttleMs && opts.throttleMs > 0) {
    const last = syncCooldown.get(userId) ?? 0;
    if (Date.now() - last < opts.throttleMs) {
      return { connected: true, synced: 0, validatedTests: 0, error: null };
    }
  }
  syncCooldown.set(userId, Date.now());

  type WhCredRow = {
    client_id: string | null;
    client_secret: string | null;
    hottok?: string | null;
    dashboard_id?: string | null;
    status?: string | null;
  };

  let whRows: WhCredRow[] = [];
  const fullWhRes = await supabase
    .from("webhooks_config")
    .select("client_id,client_secret,hottok,dashboard_id,status")
    .eq("user_id", userId)
    .eq("platform", "hotmart")
    .eq("status", "active");

  if (fullWhRes.error?.message.includes("dashboard_id")) {
    const fb = await supabase
      .from("webhooks_config")
      .select("client_id,client_secret,hottok,status")
      .eq("user_id", userId)
      .eq("platform", "hotmart")
      .eq("status", "active");
    whRows = (fb.data ?? []) as WhCredRow[];
  } else {
    whRows = (fullWhRes.data ?? []) as WhCredRow[];
  }

  const dashboardsPerCredKey = new Map<string, Set<string | null>>();
  for (const w of whRows) {
    const clientId = (w.client_id ?? "").trim();
    const clientSecret = (w.client_secret ?? "").trim();
    const hottok = (w.hottok ?? "").trim() || null;
    if (resolveHotmartBasicCandidates(clientId, clientSecret, hottok).length === 0) continue;
    const key = `${clientId}::${clientSecret}::${hottok ?? ""}`;
    let set = dashboardsPerCredKey.get(key);
    if (!set) {
      set = new Set<string | null>();
      dashboardsPerCredKey.set(key, set);
    }
    set.add(w.dashboard_id ?? null);
  }

  const credsByPair = new Map<string, HotmartCred>();
  for (const w of whRows) {
    const clientId = (w.client_id ?? "").trim();
    const clientSecret = (w.client_secret ?? "").trim();
    const hottok = (w.hottok ?? "").trim() || null;
    if (resolveHotmartBasicCandidates(clientId, clientSecret, hottok).length === 0) continue;
    const key = `${clientId}::${clientSecret}::${hottok ?? ""}`;
    if (!credsByPair.has(key)) {
      const dashSet = dashboardsPerCredKey.get(key);
      const uniqueDashboardId =
        dashSet && dashSet.size === 1 && !dashSet.has(null)
          ? (w.dashboard_id ?? null)
          : null;
      credsByPair.set(key, {
        clientId,
        clientSecret,
        hottok,
        dashboardId: uniqueDashboardId,
      });
    }
  }

  const creds = Array.from(credsByPair.values());
  if (creds.length === 0) {
    return { connected: false, synced: 0, validatedTests: 0, error: null };
  }

  const { startMs, endMs } = toMsBounds(opts);
  const collected: { item: HotmartSalesItem; credDashId: string | null; accessToken: string }[] = [];
  const tokenMap = new Map<string, string>();
  let firstError: string | null = null;

  for (const cred of creds) {
    try {
      let token = await getHotmartAccessToken(cred.clientId, cred.clientSecret, cred.hottok);
      tokenMap.set(cred.clientId || cred.dashboardId || "hotmart", token);

      const seenStatusItems: HotmartSalesItem[] = [];
      let authFailedOnce = false;

      for (let i = 0; i < HISTORY_STATUSES.length; i += 4) {
        const batch = HISTORY_STATUSES.slice(i, i + 4);
        const batchRes = await Promise.all(
          batch.map((st) =>
            fetchHotmartHistoryByStatus(token, startMs, endMs, st),
          ),
        );
        for (const r of batchRes) {
          if (r.authFailed) authFailedOnce = true;
          if (r.items.length > 0) seenStatusItems.push(...r.items);
        }
      }

      if (authFailedOnce && seenStatusItems.length === 0) {
        tokenCache.delete(`${cred.clientId}:${cred.clientSecret}:${cred.hottok ?? ""}`);
        token = await getHotmartAccessToken(cred.clientId, cred.clientSecret, cred.hottok);
        tokenMap.set(cred.clientId || cred.dashboardId || "hotmart", token);
        const retryRes = await Promise.all(
          HISTORY_STATUSES.slice(0, 4).map((st) =>
            fetchHotmartHistoryByStatus(token, startMs, endMs, st),
          ),
        );
        for (const r of retryRes) {
          if (r.authFailed) {
            throw new Error("Credenciais da API Hotmart sem permissão de leitura de vendas (401/403).");
          }
          if (r.items.length > 0) seenStatusItems.push(...r.items);
        }
      }

      for (const item of seenStatusItems) {
        collected.push({ item, credDashId: cred.dashboardId, accessToken: token });
      }
    } catch (e) {
      if (!firstError) {
        const msg = e instanceof Error ? e.message : "Erro ao consultar API da Hotmart.";
        firstError = msg.toLowerCase().includes("full authentication")
          ? `${msg}. Confira em Integrações se o Client ID e o Client Secret (de Produção, não Sandbox) foram colados corretamente sem o texto "Basic".`
          : msg;
      }
    }
  }

  // Deduplicate by purchase.transaction
  const deduped = new Map<
    string,
    { item: HotmartSalesItem; credDashId: string | null }
  >();
  for (const entry of collected) {
    const tx = entry.item.purchase?.transaction
      ? String(entry.item.purchase.transaction).trim()
      : "";
    if (!tx) continue;
    if (!deduped.has(tx)) {
      deduped.set(tx, { item: entry.item, credDashId: entry.credDashId });
    }
  }

  // Fetch commissions per unique token
  const commissionMap = new Map<string, number>();
  const uniqueTokens = Array.from(new Set(tokenMap.values()));
  await Promise.all(
    uniqueTokens.map(async (tok) => {
      const m = await fetchHotmartCommissions(tok, startMs, endMs).catch(
        () => new Map<string, number>(),
      );
      for (const [k, v] of m.entries()) {
        commissionMap.set(k, v);
      }
    }),
  );

  // Normalize collected Hotmart items
  type NormalizedEntry = {
    tx: string;
    order: NormalizedOrder;
    credDashId: string | null;
  };
  const entries: NormalizedEntry[] = [];

  for (const [tx, { item, credDashId }] of deduped.entries()) {
    const normalized = normalizePayload("hotmart", {
      event: item.purchase?.status ?? "hotmart_api",
      data: item,
    }, "history");
    if (!normalized) continue;
    if (commissionMap.has(tx)) {
      normalized.netAmount = commissionMap.get(tx)!;
    }
    entries.push({ tx, order: normalized, credDashId });
  }

  // Fetch existing orders matching these external IDs so we preserve UTMs and valid commissions
  type ExistingOrderRow = {
    id: string;
    external_order_id: string;
    net_amount: number | null;
    utm_source: string | null;
    utm_campaign: string | null;
    utm_medium: string | null;
    utm_content: string | null;
    utm_term: string | null;
    xcod: string | null;
    sck: string | null;
    created_at: string;
    dashboard_id?: string | null;
  };

  const existingByTx = new Map<string, ExistingOrderRow>();
  const txList = entries.map((e) => e.tx);
  if (txList.length > 0) {
    const fetchExisting = (withDash: boolean) =>
      supabase
        .from("sales_orders")
        .select(
          withDash
            ? "id,external_order_id,net_amount,utm_source,utm_campaign,utm_medium,utm_content,utm_term,xcod,sck,created_at,dashboard_id"
            : "id,external_order_id,net_amount,utm_source,utm_campaign,utm_medium,utm_content,utm_term,xcod,sck,created_at",
        )
        .eq("user_id", userId)
        .eq("platform", "hotmart")
        .in("external_order_id", txList);

    const res = await fetchExisting(true);
    let rows: ExistingOrderRow[] = [];
    if (res.error?.message.includes("dashboard_id")) {
      const fb = await fetchExisting(false);
      rows = (fb.data ?? []) as unknown as ExistingOrderRow[];
    } else {
      rows = (res.data ?? []) as unknown as ExistingOrderRow[];
    }
    for (const r of rows) {
      existingByTx.set(String(r.external_order_id), r);
    }
  }

  // Build merged routable list so product-level attribution learns immediately from the current batch
  const routableBatch: RoutableOrderLike[] = entries.map(({ tx, order, credDashId }) => {
    const ex = existingByTx.get(tx);
    return {
      external_order_id: order.externalOrderId,
      platform: "hotmart",
      product_name: order.productName,
      utm_campaign: order.utmCampaign ?? ex?.utm_campaign ?? null,
      utm_term: order.utmTerm ?? ex?.utm_term ?? null,
      sck: order.sck ?? ex?.sck ?? null,
      xcod: order.xcod ?? ex?.xcod ?? null,
      dashboard_id: ex?.dashboard_id ?? credDashId,
    };
  });

  const routingCtx = await loadOrderRoutingContext(supabase, userId, routableBatch);

  let upsertedCount = 0;
  let validatedTests = 0;
  let supportsDashboardCol = true;

  for (const { tx, order, credDashId } of entries) {
    const existing = existingByTx.get(tx);

    // Keep accurate PRODUCER net_amount from webhook if API didn't expose commissions for pending order
    const exNet = Number(existing?.net_amount ?? 0);
    const effectiveNet =
      !commissionMap.has(tx) &&
      order.netAmount === order.grossAmount &&
      existing &&
      exNet > 0 &&
      exNet < order.grossAmount &&
      exNet > order.grossAmount * 0.45
        ? exNet
        : order.netAmount;

    const mergedOrder: RoutableOrderLike = {
      external_order_id: order.externalOrderId,
      platform: "hotmart",
      product_name: order.productName,
      utm_campaign: order.utmCampaign ?? existing?.utm_campaign ?? null,
      utm_term: order.utmTerm ?? existing?.utm_term ?? null,
      sck: order.sck ?? existing?.sck ?? null,
      xcod: order.xcod ?? existing?.xcod ?? null,
      dashboard_id: existing?.dashboard_id ?? credDashId,
    };

    const resolvedDashId = resolveOrderDashboardId(mergedOrder, routingCtx);

    const baseRow = {
      user_id: userId,
      platform: "hotmart",
      external_order_id: order.externalOrderId,
      product_name: order.productName,
      status: order.status,
      payment_method: order.paymentMethod,
      gross_amount: order.grossAmount,
      net_amount: effectiveNet,
      utm_source: order.utmSource ?? existing?.utm_source ?? null,
      utm_campaign: order.utmCampaign ?? existing?.utm_campaign ?? null,
      utm_medium: order.utmMedium ?? existing?.utm_medium ?? null,
      utm_content: order.utmContent ?? existing?.utm_content ?? null,
      utm_term: order.utmTerm ?? existing?.utm_term ?? null,
      xcod: order.xcod ?? existing?.xcod ?? null,
      sck: order.sck ?? existing?.sck ?? null,
      created_at:
        order.occurredAt ?? existing?.created_at ?? new Date().toISOString(),
    };

    const fullPayload: Record<string, unknown> =
      supportsDashboardCol && resolvedDashId
        ? { ...baseRow, dashboard_id: resolvedDashId }
        : { ...baseRow };

    let { error: upErr } = await supabase
      .from("sales_orders")
      .upsert(fullPayload, { onConflict: "user_id,platform,external_order_id" });

    if (upErr && supportsDashboardCol && upErr.message.includes("dashboard_id")) {
      supportsDashboardCol = false;
      const retry = await supabase
        .from("sales_orders")
        .upsert(baseRow, { onConflict: "user_id,platform,external_order_id" });
      upErr = retry.error;
    }

    if (!upErr) {
      upsertedCount += 1;
    }
  }

  // Validate pending funnel tests against newly synced Hotmart orders
  const { data: pendingTests } = await supabase
    .from("tracking_tests")
    .select("id,details")
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(20);

  if (pendingTests && pendingTests.length > 0 && entries.length > 0) {
    for (const test of pendingTests) {
      const testShortId = String(test.id).slice(0, 8).toLowerCase();
      const matched = entries.find(({ tx, order }) => {
        const ex = existingByTx.get(tx);
        const ordShortId = extractTestShortId(
          order.utmTerm ?? ex?.utm_term ?? null,
          order.sck ?? ex?.sck ?? null,
          order.xcod ?? ex?.xcod ?? null,
        );
        return ordShortId === testShortId;
      });
      if (!matched) continue;
      const prevDetails = (test.details ?? {}) as Record<string, unknown>;
      const { error: tErr } = await supabase
        .from("tracking_tests")
        .update({
          status: "passed",
          details: {
            ...prevDetails,
            order_id: matched.order.externalOrderId,
            event_type: matched.order.eventType,
            order_status: matched.order.status,
            amount: matched.order.netAmount,
          },
        })
        .eq("id", test.id);
      if (!tErr) validatedTests += 1;
    }
  }

  // Also repair dashboard_id on recent sales_orders if migration 006 is active and routing differs
  if (supportsDashboardCol) {
    const { data: recentDbOrders, error: recErr } = await supabase
      .from("sales_orders")
      .select(
        "id,external_order_id,platform,product_name,utm_campaign,utm_term,sck,xcod,dashboard_id",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (!recErr && recentDbOrders) {
      for (const ord of recentDbOrders) {
        const desired = resolveOrderDashboardId(
          ord as unknown as RoutableOrderLike,
          routingCtx,
        );
        if (desired && desired !== ord.dashboard_id) {
          await supabase
            .from("sales_orders")
            .update({ dashboard_id: desired })
            .eq("id", ord.id);
        }
      }
    }
  }

  return {
    connected: true,
    synced: upsertedCount,
    validatedTests,
    error: tokenMap.size > 0 ? null : firstError,
  };
}

export async function probeHotmartIntegrationHealth(
  supabase: SupabaseClient,
  userId: string,
  activeDashboardId?: string | null,
): Promise<HotmartChannelHealth> {
  type WhHealthRow = {
    id: string;
    client_id: string | null;
    client_secret: string | null;
    hottok?: string | null;
    dashboard_id?: string | null;
    status: string;
  };

  let whRows: WhHealthRow[] = [];
  const whFull = await supabase
    .from("webhooks_config")
    .select("id,client_id,client_secret,hottok,dashboard_id,status")
    .eq("user_id", userId)
    .eq("platform", "hotmart")
    .eq("status", "active");

  if (whFull.error?.message.includes("dashboard_id")) {
    const whFb = await supabase
      .from("webhooks_config")
      .select("id,client_id,client_secret,hottok,status")
      .eq("user_id", userId)
      .eq("platform", "hotmart")
      .eq("status", "active");
    whRows = (whFb.data ?? []) as WhHealthRow[];
  } else {
    whRows = (whFull.data ?? []) as WhHealthRow[];
  }

  const scopedWh =
    activeDashboardId && whRows.some((w) => w.dashboard_id === activeDashboardId)
      ? whRows.filter((w) => w.dashboard_id === activeDashboardId)
      : whRows;

  const [evRes, earliestRes, latestRes] = await Promise.all([
    supabase
      .from("webhook_events")
      .select("status,created_at")
      .eq("user_id", userId)
      .eq("platform", "hotmart")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("sales_orders")
      .select("created_at")
      .eq("user_id", userId)
      .eq("platform", "hotmart")
      .order("created_at", { ascending: true })
      .limit(1),
    supabase
      .from("sales_orders")
      .select("created_at")
      .eq("user_id", userId)
      .eq("platform", "hotmart")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);

  const events = (evRes.data ?? []) as { status: string; created_at: string }[];
  const lastEventAt = events[0]?.created_at ?? null;
  const processedCount = events.filter((e) => e.status === "processed").length;
  const failedCount = events.filter((e) => e.status === "failed").length;

  let webhookStatus: HotmartChannelHealth["webhook"]["status"] = "unconfigured";
  if (scopedWh.length > 0 || whRows.length > 0) {
    if (!lastEventAt) {
      webhookStatus = "no_events";
    } else {
      const ageMs = Date.now() - Date.parse(lastEventAt);
      webhookStatus = ageMs > 7 * 86_400_000 ? "stale" : "healthy";
    }
  }

  let apiHealth: HotmartChannelHealth["api"] = {
    status: "missing_credentials",
    httpStatus: null,
    messagePtBr:
      "Client ID e Client Secret da API Hotmart não foram cadastrados (modo somente Webhook).",
    rawErrorCode: null,
    scopes: null,
    tokenExpiresInSec: null,
  };

  const scopedIds = new Set(scopedWh.map((w) => w.id));
  const orderedCredRows = [
    ...scopedWh,
    ...whRows.filter((w) => !scopedIds.has(w.id)),
  ].filter(
    (w) =>
      resolveHotmartBasicCandidates(
        w.client_id ?? "",
        w.client_secret ?? "",
        w.hottok,
      ).length > 0,
  );

  for (const apiCred of orderedCredRows) {
    let candidateHealth: HotmartChannelHealth["api"] | null = null;
    try {
      const tokenMeta = await getHotmartAccessTokenWithMeta(
        apiCred.client_id ?? "",
        apiCred.client_secret ?? "",
        apiCred.hottok,
      );
      const testUrl = new URL(HOTMART_HISTORY_URL);
      const now = Date.now();
      testUrl.searchParams.set("start_date", String(now - 7 * 86_400_000));
      testUrl.searchParams.set("end_date", String(now));
      testUrl.searchParams.set("max_results", "1");

      const probeRes = await fetch(testUrl.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${tokenMeta.token}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      });

      if (probeRes.ok || probeRes.status === 204) {
        candidateHealth = {
          status: "healthy",
          httpStatus: probeRes.status,
          messagePtBr: "API oficial da Hotmart autenticada e respondendo normalmente.",
          rawErrorCode: null,
          scopes: tokenMeta.scopes,
          tokenExpiresInSec: tokenMeta.expiresInSec,
        };
      } else if (probeRes.status === 429) {
        candidateHealth = {
          status: "rate_limited",
          httpStatus: 429,
          messagePtBr:
            "API da Hotmart atingiu limite temporário de requisições (429). Últimos dados válidos preservados.",
          rawErrorCode: "too_many_requests",
          scopes: tokenMeta.scopes,
          tokenExpiresInSec: tokenMeta.expiresInSec,
        };
      } else if (probeRes.status === 401 || probeRes.status === 403) {
        candidateHealth = {
          status: "auth_error",
          httpStatus: probeRes.status,
          messagePtBr:
            "Token emitido sem permissão de leitura em Vendas (401/403). Gere novas credenciais de Produção em Hotmart → Ferramentas → Credenciais Hotmart.",
          rawErrorCode: "unauthorized",
          scopes: tokenMeta.scopes,
          tokenExpiresInSec: tokenMeta.expiresInSec,
        };
      } else {
        candidateHealth = {
          status: "error",
          httpStatus: probeRes.status,
          messagePtBr: `API Hotmart retornou status HTTP ${probeRes.status}.`,
          rawErrorCode: null,
          scopes: tokenMeta.scopes,
          tokenExpiresInSec: tokenMeta.expiresInSec,
        };
      }
    } catch (e) {
      if (e instanceof HotmartOAuthError) {
        const isFullAuth = e.message.toLowerCase().includes("full authentication");
        candidateHealth = {
          status: e.httpStatus === 429 ? "rate_limited" : "auth_error",
          httpStatus: e.httpStatus,
          messagePtBr: isFullAuth
            ? 'A API REST Hotmart recusou as credenciais ("Full authentication is required"). O Webhook em tempo real continua funcionando; ajuste ou desative a API se não precisar importar histórico.'
            : e.message,
          rawErrorCode: e.rawCode,
          scopes: null,
          tokenExpiresInSec: null,
        };
      } else {
        candidateHealth = {
          status: "error",
          httpStatus: null,
          messagePtBr:
            e instanceof Error
              ? e.message
              : "Falha de rede ao verificar a API da Hotmart.",
          rawErrorCode: null,
          scopes: null,
          tokenExpiresInSec: null,
        };
      }
    }

    if (candidateHealth) {
      apiHealth = candidateHealth;
      if (candidateHealth.status === "healthy" || candidateHealth.status === "rate_limited") {
        break;
      }
    }
  }

  const earliestOrderAt =
    (earliestRes.data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
  const latestOrderAt =
    (latestRes.data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
  const lastCooldown = syncCooldown.get(userId);
  const lastValidSyncAt = lastCooldown
    ? new Date(lastCooldown).toISOString()
    : latestOrderAt ?? lastEventAt;

  const hasReliableCoverage =
    apiHealth.status === "healthy" ||
    (webhookStatus === "healthy" && processedCount > 0) ||
    Boolean(latestOrderAt);

  const isStale =
    apiHealth.status !== "healthy" &&
    webhookStatus !== "healthy";

  let summaryPtBr = "Fonte comercial Hotmart sincronizada.";
  if (apiHealth.status === "healthy" && webhookStatus === "healthy") {
    summaryPtBr = "API oficial e Webhooks ativos com conciliação completa.";
  } else if (apiHealth.status === "missing_credentials" && webhookStatus === "healthy") {
    summaryPtBr =
      "Webhook Hotmart ativo em tempo real (modo somente Webhook; API de histórico opcional não configurada).";
  } else if (apiHealth.status !== "healthy" && webhookStatus === "healthy") {
    summaryPtBr =
      "Webhooks ativos mantendo pedidos e testes em tempo real; a API REST Hotmart opcional retornou erro apenas para histórico/atrasos.";
  } else if (apiHealth.status === "healthy" && webhookStatus !== "healthy") {
    summaryPtBr =
      "API REST Hotmart ativa. Webhooks ainda sem eventos recentes nesta conta.";
  } else if (!hasReliableCoverage) {
    summaryPtBr =
      "Cobertura comercial Hotmart indisponível: não é possível concluir lucro ou prejuízo com segurança.";
  } else {
    summaryPtBr =
      "API Hotmart com falha de autenticação; exibindo último dado comercial válido salvo.";
  }

  return {
    api: apiHealth,
    webhook: {
      status: webhookStatus,
      activeWebhooksCount: Math.max(scopedWh.length, whRows.length),
      lastEventAt,
      processedCount,
      failedCount,
    },
    coverage: {
      hasReliableCoverage,
      earliestOrderAt,
      latestOrderAt,
      lastValidSyncAt,
      isStale,
      summaryPtBr,
    },
  };
}

