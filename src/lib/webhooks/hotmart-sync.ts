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

const tokenCache = new Map<string, { token: string; expiresAt: number }>();
const syncCooldown = new Map<string, number>();

export type HotmartSyncResult = {
  connected: boolean;
  synced: number;
  validatedTests: number;
  error: string | null;
};

type HotmartCred = {
  clientId: string;
  clientSecret: string;
  dashboardId: string | null;
};

type HotmartSalesItem = {
  product?: Record<string, unknown>;
  buyer?: Record<string, unknown>;
  producer?: Record<string, unknown>;
  purchase?: Record<string, unknown>;
};

async function getHotmartAccessToken(
  clientId: string,
  clientSecret: string,
): Promise<string> {
  const id = clientId.trim();
  const secret = clientSecret.trim();
  const cacheKey = `${id}:${secret}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.token;
  }

  const basic = secret.toLowerCase().startsWith("basic ")
    ? secret.slice(6).trim()
    : Buffer.from(`${id}:${secret}`).toString("base64");

  const tokenUrl = new URL(HOTMART_OAUTH_URL);
  tokenUrl.searchParams.set("grant_type", "client_credentials");
  tokenUrl.searchParams.set("client_id", id);
  tokenUrl.searchParams.set("client_secret", secret);

  const res = await fetch(tokenUrl.toString(), {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!res.ok || !json.access_token) {
    throw new Error(
      json.error_description ||
        json.error ||
        `Erro OAuth Hotmart (${res.status})`,
    );
  }

  const expiresInSec = Number(json.expires_in ?? 3600);
  const ttlMs = Math.max(60_000, (expiresInSec - 60) * 1000);
  tokenCache.set(cacheKey, {
    token: json.access_token,
    expiresAt: Date.now() + ttlMs,
  });

  return json.access_token;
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
    dashboard_id?: string | null;
    status?: string | null;
  };

  let whRows: WhCredRow[] = [];
  const fullWhRes = await supabase
    .from("webhooks_config")
    .select("client_id,client_secret,dashboard_id,status")
    .eq("user_id", userId)
    .eq("platform", "hotmart")
    .eq("status", "active");

  if (fullWhRes.error?.message.includes("dashboard_id")) {
    const fb = await supabase
      .from("webhooks_config")
      .select("client_id,client_secret,status")
      .eq("user_id", userId)
      .eq("platform", "hotmart")
      .eq("status", "active");
    whRows = (fb.data ?? []) as WhCredRow[];
  } else {
    whRows = (fullWhRes.data ?? []) as WhCredRow[];
  }

  const credsByPair = new Map<string, HotmartCred>();
  for (const w of whRows) {
    const clientId = (w.client_id ?? "").trim();
    const clientSecret = (w.client_secret ?? "").trim();
    if (!clientId || !clientSecret) continue;
    const key = `${clientId}::${clientSecret}`;
    if (!credsByPair.has(key)) {
      credsByPair.set(key, {
        clientId,
        clientSecret,
        dashboardId: w.dashboard_id ?? null,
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
      let token = await getHotmartAccessToken(cred.clientId, cred.clientSecret);
      tokenMap.set(cred.clientId, token);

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
        tokenCache.delete(`${cred.clientId}:${cred.clientSecret}`);
        token = await getHotmartAccessToken(cred.clientId, cred.clientSecret);
        tokenMap.set(cred.clientId, token);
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
        firstError =
          e instanceof Error ? e.message : "Erro ao consultar API da Hotmart.";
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
    });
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
        "id,platform,product_name,utm_campaign,utm_term,sck,xcod,dashboard_id",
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
    error: firstError,
  };
}
