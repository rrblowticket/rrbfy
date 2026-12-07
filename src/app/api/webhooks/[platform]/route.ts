import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { extractTestShortId, parseTrackingString } from "@/lib/tracking/sck";

type OrderStatus = "approved" | "pending" | "refunded" | "chargeback" | "refused";
type PaymentMethod = "pix" | "credit_card" | "debit_card" | "boleto" | "other";

type NormalizedOrder = {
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
  customerEmail: string | null;
};

const SUPPORTED_PLATFORMS = [
  "hotmart",
  "kiwify",
  "kirvano",
  "cakto",
  "mercadopago",
] as const;

type WebhookPlatform = (typeof SUPPORTED_PLATFORMS)[number];

function mapPayment(raw: unknown): PaymentMethod {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("pix")) return "pix";
  if (s.includes("debit")) return "debit_card";
  if (s.includes("boleto") || s.includes("billet") || s.includes("ticket")) return "boleto";
  if (s.includes("card") || s.includes("credit") || s.includes("cart")) return "credit_card";
  return "other";
}

function mapStatus(raw: unknown): OrderStatus | null {
  const s = String(raw ?? "").toLowerCase();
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
    s.includes("generated")
  ) {
    return "pending";
  }
  if (s.includes("refund")) return "refunded";
  if (s.includes("chargeback") || s.includes("chargedback") || s.includes("dispute")) {
    return "chargeback";
  }
  if (s.includes("refused") || s.includes("canceled") || s.includes("cancelled")) {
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

/** Parses xcod/sck/src strings like "FB|Campanha|Conjunto|Anuncio" when UTMs aren't explicit. */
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

function normalizePayload(
  platform: WebhookPlatform,
  body: Record<string, unknown>,
): NormalizedOrder | null {
  if (platform === "hotmart") {
    const data = (body.data ?? {}) as Record<string, unknown>;
    const purchase = (data.purchase ?? {}) as Record<string, unknown>;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const buyer = (data.buyer ?? {}) as Record<string, unknown>;
    const price = (purchase.price ?? {}) as Record<string, unknown>;
    const payment = (purchase.payment ?? {}) as Record<string, unknown>;
    const origin = (purchase.origin ?? {}) as Record<string, unknown>;
    const comm = Array.isArray(data.commissions)
      ? (data.commissions[0] as Record<string, unknown> | undefined)
      : undefined;

    const status = mapStatus(body.event ?? purchase.status);
    if (!status) return null;

    const gross = num(price.value ?? purchase.original_offer_price);
    const net = num(comm?.value, gross);
    const xcod = str(origin.xcod);
    const sck = str(origin.sck);
    // Hotmart 2.0.0 does not return utm_* fields: rebuild them from sck/xcod.
    const parsed = parseTrackingString(sck ?? xcod);

    return {
      eventType: String(body.event ?? "hotmart_event"),
      externalOrderId: String(purchase.transaction ?? body.id ?? Date.now()),
      productName: String(product.name ?? "Produto Hotmart"),
      status,
      paymentMethod: mapPayment(payment.type),
      grossAmount: gross,
      netAmount: net,
      utmSource: str(origin.src) ?? parsed.utmSource,
      utmCampaign: parsed.utmCampaign,
      utmMedium: parsed.utmMedium,
      utmContent: parsed.utmContent,
      utmTerm: parsed.utmTerm,
      xcod,
      sck,
      customerEmail: str(buyer.email),
    };
  }

  if (platform === "kiwify") {
    const product = (body.Product ?? {}) as Record<string, unknown>;
    const customer = (body.Customer ?? {}) as Record<string, unknown>;
    const comm = (body.Commissions ?? {}) as Record<string, unknown>;
    const tracking = (body.TrackingParameters ?? {}) as Record<string, unknown>;

    const status = mapStatus(body.order_status ?? body.webhook_event_type);
    if (!status) return null;

    // Kiwify sends values in cents in Commissions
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
      customerEmail: str(customer.email),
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
      customerEmail: str(customer.email),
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
      customerEmail: str(customer.email),
    };
  }

  // Mercado Pago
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
    customerEmail: str(payer.email),
  };
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function dispatchMetaCapi(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  order: NormalizedOrder,
) {
  const { data: pixels } = await admin
    .from("pixels_config")
    .select("pixel_id,access_token,product_name,test_event_code")
    .eq("user_id", userId)
    .eq("platform", "meta")
    .eq("status", "active");

  if (!pixels || pixels.length === 0) return;

  const matching = pixels.filter(
    (p) =>
      p.access_token &&
      (!p.product_name ||
        p.product_name.trim().toLowerCase() === order.productName.toLowerCase()),
  );

  if (matching.length === 0) return;

  const emailHash = order.customerEmail
    ? await sha256Hex(order.customerEmail)
    : undefined;

  for (const px of matching) {
    const body: Record<string, unknown> = {
      data: [
        {
          event_name: "Purchase",
          event_time: Math.floor(Date.now() / 1000),
          event_id: `rrbfy_${order.externalOrderId}`,
          action_source: "website",
          user_data: emailHash ? { em: [emailHash] } : {},
          custom_data: {
            currency: "BRL",
            value: order.netAmount,
            content_name: order.productName,
            order_id: order.externalOrderId,
          },
        },
      ],
    };
    if (px.test_event_code) {
      body.test_event_code = px.test_event_code;
    }

    await fetch(
      `https://graph.facebook.com/v21.0/${px.pixel_id}/events?access_token=${encodeURIComponent(px.access_token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ).catch(() => null);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ platform: string }> },
) {
  const { platform: rawPlatform } = await context.params;
  const platform = rawPlatform.toLowerCase() as WebhookPlatform;

  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    return NextResponse.json(
      { ok: false, error: "Plataforma não suportada." },
      { status: 400 },
    );
  }

  if (!isAdminConfigured) {
    return NextResponse.json(
      {
        ok: false,
        error: "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.",
      },
      { status: 500 },
    );
  }

  const url = new URL(request.url);
  const queryToken = url.searchParams.get("token") ?? "";
  const headerToken =
    request.headers.get("x-webhook-token") ??
    request.headers.get("x-hotmart-hottok") ??
    request.headers.get("hottok") ??
    "";
  const token = queryToken || headerToken;

  if (!token) {
    return NextResponse.json(
      { ok: false, error: "Token do webhook ausente." },
      { status: 401 },
    );
  }

  const admin = createAdminClient();
  const { data: config } = await admin
    .from("webhooks_config")
    .select("id,user_id,status,hottok")
    .eq("platform", platform)
    .or(`secret_token.eq.${token},hottok.eq.${token}`)
    .maybeSingle();

  if (!config || config.status !== "active") {
    return NextResponse.json(
      { ok: false, error: "Webhook inválido ou inativo." },
      { status: 401 },
    );
  }

  // The secret URL token (wh_...) already authenticates the request. A Hottok
  // mismatch (commonly the Hotmart "Basic" credential pasted in the Hottok
  // field) used to reject every event with 401 and nothing reached the
  // platform. Only reject when the request was NOT authenticated by the URL
  // token; otherwise keep processing and log a warning in webhook_events.
  const sentHottok = request.headers.get("x-hotmart-hottok");
  const hottokMismatch =
    platform === "hotmart" && Boolean(config.hottok) && Boolean(sentHottok) && sentHottok !== config.hottok;
  if (hottokMismatch && !queryToken) {
    return NextResponse.json(
      { ok: false, error: "Hottok inválido." },
      { status: 401 },
    );
  }
  const hottokWarning = hottokMismatch
    ? "Aviso: o Hottok enviado pela Hotmart é diferente do cadastrado no webhook. Evento aceito pelo token da URL."
    : null;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido." }, { status: 400 });
  }

  const normalized = normalizePayload(platform, body);

  if (!normalized) {
    await admin.from("webhook_events").insert({
      user_id: config.user_id,
      platform,
      event_type: String(body.event ?? body.order_status ?? "ignored"),
      status: "ignored",
      payload: body,
    });
    return NextResponse.json({ ok: true, status: "ignored" });
  }

  const { error: upsertErr } = await admin.from("sales_orders").upsert(
    {
      user_id: config.user_id,
      platform,
      external_order_id: normalized.externalOrderId,
      product_name: normalized.productName,
      status: normalized.status,
      payment_method: normalized.paymentMethod,
      gross_amount: normalized.grossAmount,
      net_amount: normalized.netAmount,
      utm_source: normalized.utmSource,
      utm_campaign: normalized.utmCampaign,
      utm_medium: normalized.utmMedium,
      utm_content: normalized.utmContent,
      utm_term: normalized.utmTerm,
      xcod: normalized.xcod,
      sck: normalized.sck,
    },
    { onConflict: "user_id,platform,external_order_id" },
  );

  await admin.from("webhook_events").insert({
    user_id: config.user_id,
    platform,
    event_type: normalized.eventType,
    status: upsertErr ? "failed" : "processed",
    error_message: upsertErr?.message ?? hottokWarning,
    payload: body,
  });

  // If this order came from a funnel tracking test, mark the test as passed.
  // Runs before the upsert error check: the event reaching us is what the
  // test validates.
  await markTrackingTest(admin, config.user_id, normalized);

  if (upsertErr) {
    return NextResponse.json(
      { ok: false, error: upsertErr.message },
      { status: 500 },
    );
  }

  if (normalized.status === "approved") {
    await dispatchMetaCapi(admin, config.user_id, normalized);
  }

  return NextResponse.json({ ok: true, orderId: normalized.externalOrderId });
}

async function markTrackingTest(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  order: NormalizedOrder,
) {
  const shortId = extractTestShortId(order.utmTerm, order.sck, order.xcod);
  const isTestOrder =
    Boolean(shortId) ||
    (order.utmCampaign ?? "").startsWith("CampanhaTesteUtms") ||
    (order.sck ?? "").includes("CampanhaTesteUtms") ||
    (order.xcod ?? "").includes("CampanhaTesteUtms");
  if (!isTestOrder) return;

  const { data: pendingTests } = await admin
    .from("tracking_tests")
    .select("id,details")
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(20);

  const list = pendingTests ?? [];
  const target = shortId
    ? list.find((t) => String(t.id).toLowerCase().startsWith(shortId))
    : list[0];
  if (!target) return;

  const prevDetails = (target.details ?? {}) as Record<string, unknown>;
  await admin
    .from("tracking_tests")
    .update({
      status: "passed",
      details: {
        ...prevDetails,
        order_id: order.externalOrderId,
        event_type: order.eventType,
        order_status: order.status,
        amount: order.netAmount,
      },
    })
    .eq("id", target.id);
}
