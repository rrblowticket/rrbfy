import type { SupabaseClient } from "@supabase/supabase-js";
import {
  extractAttributionContextToken,
  parseTrackingString,
  pickBestTrackingString,
  stripAttributionContextToken,
} from "@/lib/tracking/sck";

export type OrderStatus =
  | "approved"
  | "pending"
  | "refunded"
  | "disputed"
  | "chargeback"
  | "refused";

export type PaymentMethod =
  | "pix"
  | "credit_card"
  | "debit_card"
  | "boleto"
  | "other";

export type NormalizedOrder = {
  eventType: string;
  externalOrderId: string;
  productName: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  grossAmount: number;
  netAmount: number;
  utmSource: string | null;
  utmCampaign: string | null;
  utmMedium: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  xcod: string | null;
  sck: string | null;
  contextToken?: string | null;
  customerEmail: string | null;
  occurredAt: string | null;
};

export const SUPPORTED_PLATFORMS = [
  "hotmart",
  "kiwify",
  "kirvano",
  "cakto",
  "mercadopago",
] as const;

export type WebhookPlatform = (typeof SUPPORTED_PLATFORMS)[number];

/**
 * Groups multi-item checkouts (like Hotmart main product + Order Bumps HP...C1, HP...C2, etc.)
 * into a single checkout key for conversion funnel and unique order counts.
 */
export function rootCheckoutKey(platform: string, externalOrderId: string): string {
  const cleanId = externalOrderId.trim();
  if (platform === "hotmart") {
    const match = /^([A-Z]*\d{6,})C\d+$/i.exec(cleanId);
    if (match) return `hotmart:${match[1].toUpperCase()}`;
  }
  return `${platform}:${cleanId}`;
}

export function parseEpochOrIso(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  let ms: number | null = null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    ms = raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : null;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      ms = n > 1e12 ? n : n > 1e9 ? n * 1000 : null;
    } else {
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed)) ms = parsed;
    }
  }
  if (ms === null) return null;
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  if (Number.isNaN(year) || year < 2020 || year > 2035) return null;
  return d.toISOString();
}

function mapPayment(raw: unknown): PaymentMethod {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("pix")) return "pix";
  if (s.includes("debit")) return "debit_card";
  if (s.includes("boleto") || s.includes("billet") || s.includes("ticket")) return "boleto";
  if (s.includes("card") || s.includes("credit") || s.includes("cart")) return "credit_card";
  return "other";
}

export function mapStatus(raw: unknown): OrderStatus | null {
  const s = String(raw ?? "").toLowerCase().trim();
  if (!s) return null;
  if (
    s.includes("approved") ||
    s.includes("complete") ||
    s === "paid" ||
    s === "accredited"
  ) {
    return "approved";
  }
  if (
    s.includes("waiting") ||
    s.includes("pending") ||
    s.includes("printed") ||
    s.includes("generated") ||
    s.includes("under_analisys") ||
    s.includes("under_analysis") ||
    s.includes("processing_transaction") ||
    s === "started" ||
    s === "pre_order" ||
    s.includes("delayed") ||
    s.includes("overdue")
  ) {
    return "pending";
  }
  if (s.includes("refund") || s.includes("protest")) return "refunded";
  if (s.includes("chargeback") || s.includes("chargedback") || s.includes("dispute")) {
    return "chargeback";
  }
  if (
    s.includes("refused") ||
    s.includes("canceled") ||
    s.includes("cancelled") ||
    s.includes("expired") ||
    s.includes("no_funds") ||
    s.includes("blocked")
  ) {
    return "refused";
  }
  return null;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function splitPipeFallback(
  raw: string | null,
  current: {
    utmSource: string | null;
    utmCampaign: string | null;
    utmMedium: string | null;
    utmContent: string | null;
  },
) {
  if (!raw || !raw.includes("|")) return current;
  const parts = raw.split("|").map((p) => p.trim() || null);
  return {
    utmSource: current.utmSource ?? parts[0] ?? null,
    utmCampaign: current.utmCampaign ?? parts[1] ?? null,
    utmMedium: current.utmMedium ?? parts[2] ?? null,
    utmContent: current.utmContent ?? parts[3] ?? null,
  };
}

const HOTMART_SMOKE_TEST_TX_IDS = new Set([
  "HP16015479281022",
  "HP12345678901234",
]);

export function isSyntheticWebhookSmokeTestOrder(order: {
  platform?: string | null;
  external_order_id?: string | null;
  externalOrderId?: string | null;
  product_name?: string | null;
  productName?: string | null;
  customer_email?: string | null;
  customerEmail?: string | null;
}): boolean {
  const extId = String(order.external_order_id ?? order.externalOrderId ?? "")
    .trim()
    .toUpperCase();
  if (
    HOTMART_SMOKE_TEST_TX_IDS.has(extId) ||
    /^(?:TEST|WEBHOOK[_-]?TEST|PING[_-]?TEST|000000+)$/i.test(extId)
  ) {
    return true;
  }

  const prod = String(order.product_name ?? order.productName ?? "")
    .trim()
    .toLowerCase();
  if (
    /^produto\s+test(?:e)?\s+postback\d*$/i.test(prod) ||
    prod === "test product" ||
    prod === "produto de teste webhook"
  ) {
    return true;
  }

  const email = String(order.customer_email ?? order.customerEmail ?? "")
    .trim()
    .toLowerCase();
  if (
    /^testecomprador\d*postman\d*@example\.com$/i.test(email) ||
    /^test(?:e)?[_.-]?(?:buyer|comprador|webhook).*@example\.com$/i.test(email)
  ) {
    return true;
  }

  return false;
}

export function isPlatformWebhookSmokeTestPayload(
  platform: WebhookPlatform,
  body: Record<string, unknown>,
): boolean {
  if (body.test === true || body.is_test === true) return true;

  if (platform === "hotmart") {
    const hottok = String(body.hottok ?? "").trim().toLowerCase();
    if (hottok === "test" || hottok.startsWith("test_")) return true;
    const data = (body.data ?? {}) as Record<string, unknown>;
    const purchase = (data.purchase ?? {}) as Record<string, unknown>;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const buyer = (data.buyer ?? {}) as Record<string, unknown>;
    if (product.id === 0 || String(product.id ?? "").trim() === "0") {
      return true;
    }
    return isSyntheticWebhookSmokeTestOrder({
      platform: "hotmart",
      externalOrderId: String(purchase.transaction ?? body.id ?? ""),
      productName: typeof product.name === "string" ? product.name : null,
      customerEmail: typeof buyer.email === "string" ? buyer.email : null,
    });
  }

  if (platform === "mercadopago") {
    if (body.live_mode === false) return true;
  }

  const data = (body.data ?? body) as Record<string, unknown>;
  const prodObj = (body.Product ?? data.product ?? {}) as Record<string, unknown>;
  const custObj = (body.Customer ?? body.customer ?? data.customer ?? body.payer ?? {}) as Record<string, unknown>;
  return isSyntheticWebhookSmokeTestOrder({
    platform,
    externalOrderId: String(
      body.order_id ?? body.sale_id ?? data.id ?? body.id ?? "",
    ),
    productName: String(
      prodObj.product_name ?? prodObj.name ?? body.description ?? "",
    ),
    customerEmail: typeof custObj.email === "string" ? custObj.email : null,
  });
}

// Webhook event type is authoritative: a logistics, club or subscription payload
// may also contain an APPROVED purchase, but is not a new financial event.
const HOTMART_ORDER_EVENTS = new Set([
  "PURCHASE_APPROVED", "PURCHASE_COMPLETE", "PURCHASE_BILLET_PRINTED",
  "PURCHASE_DELAYED", "PURCHASE_CANCELED", "PURCHASE_EXPIRED",
  "PURCHASE_REFUNDED", "PURCHASE_CHARGEBACK", "PURCHASE_PROTEST",
]);

export function shouldDispatchMetaPurchase(platform: WebhookPlatform, order: Pick<NormalizedOrder, "status" | "eventType">): boolean {
  return order.status === "approved" &&
    (platform !== "hotmart" || order.eventType.trim().toUpperCase() === "PURCHASE_APPROVED");
}

export function normalizePayload(
  platform: WebhookPlatform,
  body: Record<string, unknown>,
  source: "webhook" | "history" = "webhook",
): NormalizedOrder | null {
  if (isPlatformWebhookSmokeTestPayload(platform, body)) {
    return null;
  }

  if (platform === "hotmart") {
    const rawEvent = String(body.event ?? "").toUpperCase();
    if (source === "webhook" && !HOTMART_ORDER_EVENTS.has(rawEvent)) {
      return null;
    }

    const data = (body.data ?? {}) as Record<string, unknown>;
    const purchase = (data.purchase ?? {}) as Record<string, unknown>;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const buyer = (data.buyer ?? {}) as Record<string, unknown>;
    const price = (purchase.price ?? {}) as Record<string, unknown>;
    const payment = (purchase.payment ?? {}) as Record<string, unknown>;
    const rawPurchaseOrigin = (purchase.origin ?? {}) as Record<string, unknown>;
    const rawDataOrigin = (data.origin ?? {}) as Record<string, unknown>;
    const origin = { ...rawDataOrigin, ...rawPurchaseOrigin };
    const rawPurchaseTracking = (purchase.tracking ?? {}) as Record<string, unknown>;
    const rawDataTracking = (data.tracking ?? {}) as Record<string, unknown>;
    const tracking = { ...rawDataTracking, ...rawPurchaseTracking };

    // Hotmart distinguishes an open dispute/refund request from a confirmed chargeback or refund.
    const rawStatus = String(purchase.status ?? "").trim().toUpperCase();
    const status = rawEvent === "PURCHASE_REFUNDED" ? "refunded"
      : rawEvent === "PURCHASE_CHARGEBACK" ? "chargeback"
      : rawEvent === "PURCHASE_PROTEST" || rawStatus === "DISPUTE" || rawStatus === "PROTESTED" || rawStatus === "PROTEST" ? "disputed"
      : mapStatus(purchase.status) ?? mapStatus(body.event);
    if (!status || !str(purchase.transaction) || !str(product.name)) return null;

    const origOffer = purchase.original_offer_price as
      | Record<string, unknown>
      | number
      | undefined;
    const fullPrice = purchase.full_price as
      | Record<string, unknown>
      | number
      | undefined;
    const gross = num(
      price.value ??
        (typeof fullPrice === "object" && fullPrice !== null ? fullPrice.value : fullPrice) ??
        (typeof origOffer === "object" && origOffer !== null ? origOffer.value : origOffer),
    );

    // Hotmart v2.0.0 sends commissions array with MARKETPLACE (platform fee), PRODUCER, COPRODUCER, AFFILIATE.
    // Never pick commissions[0] blindly because MARKETPLACE is often index 0!
    const commissions = Array.isArray(data.commissions)
      ? (data.commissions as Record<string, unknown>[])
      : [];
    const bySource = (src: string) =>
      commissions.find((c) => String(c?.source ?? "").toUpperCase() === src);

    const producerComm = bySource("PRODUCER");
    const partnerComm =
      bySource("COPRODUCER") ?? bySource("CO_PRODUCER") ?? bySource("AFFILIATE");
    const marketplaceComm = bySource("MARKETPLACE");
    const hotmartFee = (purchase.hotmart_fee ?? {}) as Record<string, unknown>;
    const feeTotal = num(hotmartFee.total, 0);

    let net = gross;
    if (producerComm && num(producerComm.value, -1) >= 0) {
      net = num(producerComm.value, gross);
    } else if (partnerComm && num(partnerComm.value, -1) >= 0) {
      net = num(partnerComm.value, gross);
    } else if (
      marketplaceComm &&
      gross > 0 &&
      num(marketplaceComm.value, 0) > 0 &&
      num(marketplaceComm.value, 0) < gross
    ) {
      net = Number((gross - num(marketplaceComm.value, 0)).toFixed(2));
    } else if (feeTotal > 0 && feeTotal < gross) {
      net = Number((gross - feeTotal).toFixed(2));
    }

    const xcod = str(origin.xcod) ?? str(tracking.external_code);
    const sck = str(origin.sck) ?? str(tracking.source_sck);
    const src = str(origin.src) ?? str(tracking.source);
    const cleanSrcForUtm = stripAttributionContextToken(src);
    const trackingStr = pickBestTrackingString(xcod, sck, cleanSrcForUtm);
    const parsed = parseTrackingString(trackingStr);

    return {
      eventType: String(body.event ?? purchase.status ?? "hotmart_event"),
      externalOrderId: String(purchase.transaction ?? body.id ?? Date.now()),
      productName: String(product.name ?? "Produto Hotmart"),
      status,
      paymentMethod: mapPayment(payment.type ?? payment.method),
      grossAmount: gross,
      netAmount: net,
      utmSource:
        parsed.utmSource ??
        str(origin.utm_source) ??
        str(tracking.utm_source) ??
        cleanSrcForUtm,
      utmCampaign:
        parsed.utmCampaign ??
        str(origin.utm_campaign) ??
        str(tracking.utm_campaign),
      utmMedium:
        parsed.utmMedium ??
        str(origin.utm_medium) ??
        str(tracking.utm_medium),
      utmContent:
        parsed.utmContent ??
        str(origin.utm_content) ??
        str(tracking.utm_content),
      utmTerm:
        parsed.utmTerm ??
        str(origin.utm_term) ??
        str(tracking.utm_term),
      xcod,
      sck,
      contextToken: extractAttributionContextToken(
        xcod,
        sck,
        src,
        str(origin.rrbfy_ctx),
        str(tracking.rrbfy_ctx),
      ),
      customerEmail: str(buyer.email),
      occurredAt: parseEpochOrIso(
        purchase.order_date ?? body.creation_date ?? purchase.approved_date,
      ),
    };
  }

  if (platform === "kiwify") {
    const product = (body.Product ?? {}) as Record<string, unknown>;
    const customer = (body.Customer ?? {}) as Record<string, unknown>;
    const comm = (body.Commissions ?? {}) as Record<string, unknown>;
    const tracking = (body.TrackingParameters ?? {}) as Record<string, unknown>;

    const status = mapStatus(body.order_status ?? body.webhook_event_type);
    if (!status) return null;

    const gross = num(comm.charge_amount) / 100 || num(body.amount);
    const net = num(comm.my_commission) / 100 || gross;

    return {
      eventType: String(body.webhook_event_type ?? body.order_status ?? "kiwify"),
      externalOrderId: String(body.order_id ?? Date.now()),
      productName: String(product.product_name ?? "Produto Kiwify"),
      status,
      paymentMethod: mapPayment(body.payment_method),
      grossAmount: gross,
      netAmount: net,
      utmSource: str(tracking.utm_source),
      utmCampaign: str(tracking.utm_campaign),
      utmMedium: str(tracking.utm_medium),
      utmContent: str(tracking.utm_content),
      utmTerm: str(tracking.utm_term),
      xcod: str(tracking.src),
      sck: str(tracking.sck),
      contextToken: extractAttributionContextToken(
        str(tracking.sck),
        str(tracking.src),
        str(tracking.rrbfy_ctx),
      ),
      customerEmail: str(customer.email),
      occurredAt: parseEpochOrIso(body.created_at ?? body.approved_date ?? body.date_created),
    };
  }

  if (platform === "cakto") {
    const data = (body.data ?? body) as Record<string, unknown>;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const customer = (data.customer ?? {}) as Record<string, unknown>;
    const status = mapStatus(body.event ?? data.status);
    if (!status) return null;

    const gross = num(data.amount ?? data.baseAmount);
    const net = num(data.netAmount ?? data.amount, gross);
    const sck = str(data.sck);
    const utms = splitPipeFallback(sck, {
      utmSource: str(data.utm_source),
      utmCampaign: str(data.utm_campaign),
      utmMedium: str(data.utm_medium),
      utmContent: str(data.utm_content),
    });

    return {
      eventType: String(body.event ?? data.status ?? "cakto"),
      externalOrderId: String(data.id ?? data.refId ?? Date.now()),
      productName: String(product.name ?? data.offer_name ?? "Produto Cakto"),
      status,
      paymentMethod: mapPayment(data.paymentMethod),
      grossAmount: gross,
      netAmount: net,
      ...utms,
      utmTerm: str(data.utm_term),
      xcod: str(data.src),
      sck,
      contextToken: extractAttributionContextToken(
        sck,
        str(data.src),
        str(data.rrbfy_ctx),
      ),
      customerEmail: str(customer.email),
      occurredAt: parseEpochOrIso(data.createdAt ?? data.created_at ?? body.created_at),
    };
  }

  if (platform === "kirvano") {
    const products = Array.isArray(body.products)
      ? (body.products[0] as Record<string, unknown> | undefined)
      : undefined;
    const customer = (body.customer ?? {}) as Record<string, unknown>;
    const utm = (body.utm ?? {}) as Record<string, unknown>;
    const status = mapStatus(body.event ?? body.status);
    if (!status) return null;

    const gross = num(body.total_price ?? body.amount);
    const net = num(body.net_price ?? body.total_price, gross);

    return {
      eventType: String(body.event ?? "kirvano"),
      externalOrderId: String(body.sale_id ?? body.checkout_id ?? Date.now()),
      productName: String(products?.name ?? "Produto Kirvano"),
      status,
      paymentMethod: mapPayment(body.payment_method),
      grossAmount: gross,
      netAmount: net,
      utmSource: str(utm.utm_source),
      utmCampaign: str(utm.utm_campaign),
      utmMedium: str(utm.utm_medium),
      utmContent: str(utm.utm_content),
      utmTerm: str(utm.utm_term),
      xcod: str(utm.src),
      sck: str(utm.sck),
      contextToken: extractAttributionContextToken(
        str(utm.sck),
        str(utm.src),
        str(utm.rrbfy_ctx),
      ),
      customerEmail: str(customer.email),
      occurredAt: parseEpochOrIso(body.created_at ?? body.finished_at ?? body.approved_date),
    };
  }

  const status = mapStatus(body.status ?? body.action);
  if (!status) return null;
  const meta = (body.metadata ?? {}) as Record<string, unknown>;
  const payer = (body.payer ?? {}) as Record<string, unknown>;
  const gross = num(body.transaction_amount);

  return {
    eventType: String(body.action ?? body.status ?? "mercadopago"),
    externalOrderId: String(body.id ?? Date.now()),
    productName: String(body.description ?? meta.product_name ?? "Venda Mercado Pago"),
    status,
    paymentMethod: mapPayment(body.payment_method_id ?? body.payment_type_id),
    grossAmount: gross,
    netAmount: num(meta.net_amount, gross),
    utmSource: str(meta.utm_source),
    utmCampaign: str(meta.utm_campaign),
    utmMedium: str(meta.utm_medium),
    utmContent: str(meta.utm_content),
    utmTerm: str(meta.utm_term),
    xcod: str(meta.xcod),
    sck: str(meta.sck),
    contextToken: extractAttributionContextToken(
      str(meta.sck),
      str(meta.src),
      str(meta.rrbfy_ctx),
    ),
    customerEmail: str(payer.email),
    occurredAt: parseEpochOrIso(body.date_created ?? body.date_approved ?? body.created_at),
  };
}

/**
 * Deletes known synthetic webhook configuration smoke-test rows (such as Hotmart's
 * "Produto test postback2" / HP16015479281022) from `sales_orders`.
 */
export async function purgeSyntheticSmokeTestOrders(
  supabase: SupabaseClient,
  userId?: string,
): Promise<number> {
  let q = supabase
    .from("sales_orders")
    .select("id,platform,external_order_id,product_name")
    .or(
      "external_order_id.in.(HP16015479281022,HP12345678901234),product_name.ilike.Produto test postback%,product_name.ilike.Produto teste postback%",
    );
  if (userId) {
    q = q.eq("user_id", userId);
  }
  const { data } = await q;
  const rows = (data ?? []) as Array<{
    id: string;
    platform?: string | null;
    external_order_id?: string | null;
    product_name?: string | null;
  }>;
  const idsToDelete = rows
    .filter((r) => isSyntheticWebhookSmokeTestOrder(r))
    .map((r) => r.id);
  if (idsToDelete.length === 0) return 0;

  let delQ = supabase.from("sales_orders").delete().in("id", idsToDelete);
  if (userId) {
    delQ = delQ.eq("user_id", userId);
  }
  const { error } = await delQ;
  return error ? 0 : idsToDelete.length;
}

/**
 * Re-parses stored raw Hotmart payloads in `webhook_events` to fix historical orders
 * that previously stored `commissions[0]` (`MARKETPLACE` fee) instead of `PRODUCER` commission
 * or missed/truncated UTMs from `xcod`/`sck`.
 */
export async function repairHotmartOrdersForUser(
  supabase: SupabaseClient,
  userId?: string,
): Promise<number> {
  const purged = await purgeSyntheticSmokeTestOrders(supabase, userId).catch(() => 0);

  let evQuery = supabase
    .from("webhook_events")
    .select("payload,created_at")
    .eq("platform", "hotmart")
    .order("created_at", { ascending: false })
    .limit(250);

  if (userId) {
    evQuery = evQuery.eq("user_id", userId);
  }

  const { data: events } = await evQuery;
  if (!events || events.length === 0) return purged;

  const hasMetaId = (v: string | null | undefined) =>
    Boolean(v && /(?:^|\|)\d{8,}$/.test(v.trim()));
  const pickUtm = (
    prevVal: string | null | undefined,
    nextVal: string | null | undefined,
  ) => {
    if (!nextVal) return prevVal ?? null;
    if (!prevVal) return nextVal;
    if (!hasMetaId(prevVal) && hasMetaId(nextVal)) return nextVal;
    return prevVal;
  };

  type ExpectedOrderState = {
    gross: number;
    net: number;
    utmSource: string | null;
    utmCampaign: string | null;
    utmMedium: string | null;
    utmContent: string | null;
    utmTerm: string | null;
    xcod: string | null;
    sck: string | null;
  };

  const expectedByExternalId = new Map<string, ExpectedOrderState>();
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (!ev.payload || typeof ev.payload !== "object") continue;
    const normalized = normalizePayload("hotmart", ev.payload as Record<string, unknown>);
    if (!normalized) continue;
    const prev = expectedByExternalId.get(normalized.externalOrderId);
    expectedByExternalId.set(normalized.externalOrderId, {
      gross: normalized.grossAmount,
      net: normalized.netAmount,
      utmSource: prev?.utmSource ?? normalized.utmSource ?? null,
      utmCampaign: pickUtm(prev?.utmCampaign, normalized.utmCampaign),
      utmMedium: pickUtm(prev?.utmMedium, normalized.utmMedium),
      utmContent: pickUtm(prev?.utmContent, normalized.utmContent),
      utmTerm: prev?.utmTerm ?? normalized.utmTerm ?? null,
      xcod:
        pickBestTrackingString(normalized.xcod, prev?.xcod) ??
        normalized.xcod ??
        prev?.xcod ??
        null,
      sck:
        pickBestTrackingString(normalized.sck, prev?.sck) ??
        normalized.sck ??
        prev?.sck ??
        null,
    });
  }

  if (expectedByExternalId.size === 0) return 0;

  let ordQuery = supabase
    .from("sales_orders")
    .select(
      "id,external_order_id,gross_amount,net_amount,utm_source,utm_campaign,utm_medium,utm_content,utm_term,xcod,sck",
    )
    .eq("platform", "hotmart")
    .order("created_at", { ascending: false })
    .limit(250);

  if (userId) {
    ordQuery = ordQuery.eq("user_id", userId);
  }

  const { data: orders } = await ordQuery;
  if (!orders || orders.length === 0) return 0;

  let repaired = 0;
  for (const order of orders) {
    const expected = expectedByExternalId.get(String(order.external_order_id));
    if (!expected) continue;
    const updates: Record<string, unknown> = {};
    const curNet = Number(order.net_amount ?? 0);
    const curGross = Number(order.gross_amount ?? 0);
    if (Math.abs(curNet - expected.net) >= 0.01) {
      updates.net_amount = expected.net;
    }
    if (Math.abs(curGross - expected.gross) >= 0.01) {
      updates.gross_amount = expected.gross;
    }

    const curSource = str(order.utm_source);
    const curCampaign = str(order.utm_campaign);
    const curMedium = str(order.utm_medium);
    const curContent = str(order.utm_content);
    const curTerm = str(order.utm_term);
    const curXcod = str(order.xcod);
    const curSck = str(order.sck);

    if (!curSource && expected.utmSource) updates.utm_source = expected.utmSource;
    if (
      expected.utmCampaign &&
      (!curCampaign || (!hasMetaId(curCampaign) && hasMetaId(expected.utmCampaign)))
    ) {
      updates.utm_campaign = expected.utmCampaign;
    }
    if (
      expected.utmMedium &&
      (!curMedium || (!hasMetaId(curMedium) && hasMetaId(expected.utmMedium)))
    ) {
      updates.utm_medium = expected.utmMedium;
    }
    if (
      expected.utmContent &&
      (!curContent || (!hasMetaId(curContent) && hasMetaId(expected.utmContent)))
    ) {
      updates.utm_content = expected.utmContent;
    }
    if (!curTerm && expected.utmTerm) updates.utm_term = expected.utmTerm;
    if (expected.xcod && (!curXcod || (!curXcod.includes("|") && expected.xcod.includes("|")))) {
      updates.xcod = expected.xcod;
    }
    if (expected.sck && (!curSck || (!curSck.includes("|") && expected.sck.includes("|")))) {
      updates.sck = expected.sck;
    }

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase
        .from("sales_orders")
        .update(updates)
        .eq("id", order.id);
      if (!error) repaired += 1;
    }
  }

  return repaired + purged;
}
