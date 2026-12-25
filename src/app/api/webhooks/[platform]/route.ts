import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { extractTestShortId } from "@/lib/tracking/sck";
import { sendPurchaseOnce } from "@/lib/webhooks/purchase-delivery";
import { verifiedCheckoutTestContext, type CheckoutTestContext } from "@/lib/tracking/checkout-test-context";
import { TEST_PIXEL_ID } from "@/lib/meta/web-event-test";
import {
  isPlatformWebhookSmokeTestPayload,
  normalizePayload,
  shouldDispatchMetaPurchase,
  SUPPORTED_PLATFORMS,
  type NormalizedOrder,
  type WebhookPlatform,
} from "@/lib/webhooks/normalize";
import {
  loadOrderRoutingContext,
  resolveOrderDashboardId,
} from "@/lib/data/order-routing";

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

type CapiPixelRow = {
  pixel_id: string;
  access_token: string | null;
  product_name: string | null;
  test_event_code: string | null;
  dashboard_id?: string | null;
  delivery_method?: string | null;
  purchase_send_mode?: string | null;
  purchase_value_mode?: string | null;
};

async function dispatchMetaCapi(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  platform: WebhookPlatform,
  order: NormalizedOrder,
  resolvedDashboardId: string | null,
) {
  if (!resolvedDashboardId || order.status !== "approved") return;
  const fullPxRes = await admin
    .from("pixels_config")
    .select(
      "pixel_id,access_token,product_name,test_event_code,dashboard_id,delivery_method,purchase_send_mode,purchase_value_mode",
    )
    .eq("user_id", userId)
    .eq("platform", "meta")
    .eq("status", "active")
    .eq("dashboard_id", resolvedDashboardId);

  if (fullPxRes.error) {
    console.warn("[rrbfy purchase] pixel lookup failed", fullPxRes.error.code);
    return;
  }
  const pixels = (fullPxRes.data ?? []) as CapiPixelRow[];

  if (pixels.length === 0) return;

  const isFunnelTestOrder =
    Boolean(extractTestShortId(order.utmTerm, order.sck, order.xcod)) ||
    (order.utmCampaign ?? "").startsWith("CampanhaTesteUtms") ||
    (order.sck ?? "").includes("CampanhaTesteUtms") ||
    (order.xcod ?? "").includes("CampanhaTesteUtms");

  const candidates = pixels.filter(
    (p) => Boolean(p.access_token) && p.delivery_method !== "browser",
  );
  if (candidates.length === 0) return;

  const scopedPixels = candidates.filter((p) => p.dashboard_id === resolvedDashboardId);

  const matching = scopedPixels.filter(
    (p) =>
      !p.product_name ||
      p.product_name.trim().toLowerCase() === order.productName.trim().toLowerCase(),
  );

  if (matching.length === 0) return;

  const legacy = await admin.from("meta_purchase_dispatches").select("pixel_id")
    .eq("user_id", userId).eq("platform", platform)
    .eq("external_order_id", order.externalOrderId).eq("pixel_id", "__legacy__").maybeSingle();
  if (legacy.error || legacy.data) return; // Fail closed; historical deliveries were not verifiable.

  let checkoutContext: CheckoutTestContext | null = null;
  const testShortId = extractTestShortId(order.utmTerm, order.sck, order.xcod);
  if (platform === "hotmart" && isFunnelTestOrder && testShortId) {
    const { data: tests } = await admin.from("tracking_tests").select("id,test_url,details")
      .eq("user_id",userId).eq("platform","hotmart").eq("details->>dashboard_id",resolvedDashboardId)
      .eq("details->>order_id",order.externalOrderId).limit(5);
    const matched = (tests ?? []).find(t=>String(t.id).slice(0,8).toLowerCase()===testShortId);
    if (matched) checkoutContext = verifiedCheckoutTestContext((matched.details as Record<string,unknown>)?.checkout_context, matched.test_url, matched.id, testShortId);
  }

  const emailHash = order.customerEmail
    ? await sha256Hex(order.customerEmail)
    : undefined;

  for (const px of matching) {
    // Do not send production purchases to a test pixel, or funnel tests to production.
    if (isFunnelTestOrder !== Boolean(px.test_event_code?.trim())) continue;

    const value =
      px.purchase_value_mode === "commission_only"
        ? order.netAmount
        : order.grossAmount > 0
          ? order.grossAmount
          : order.netAmount;

    const useCheckoutContext = px.pixel_id.trim() === TEST_PIXEL_ID && isFunnelTestOrder ? checkoutContext : null;
    const body: Record<string, unknown> = {
      data: [
        {
          event_name: "Purchase",
          event_time: Math.floor(Date.now() / 1000),
          event_id: `rrbfy_${order.externalOrderId}`,
          action_source: "website",
          ...(useCheckoutContext ? {event_source_url:useCheckoutContext.source_url} : {}),
          user_data: { ...(emailHash ? {em:[emailHash]} : {}), ...(useCheckoutContext ? {client_user_agent:useCheckoutContext.user_agent} : {}) },
          custom_data: {
            currency: "BRL",
            value,
            content_name: order.productName,
            order_id: order.externalOrderId,
          },
        },
      ],
    };
    if (px.test_event_code) {
      body.test_event_code = px.test_event_code;
    }

    const pixelIds = px.pixel_id
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const pixelId of pixelIds) {
      if (!/^\d+$/.test(pixelId)) continue;
      const key = { user_id: userId, platform, external_order_id: order.externalOrderId, pixel_id: pixelId };
      await sendPurchaseOnce(
        async () => {
          const { error } = await admin.from("meta_purchase_dispatches").insert({
            ...key, dashboard_id: resolvedDashboardId, status: "claimed", test_mode: isFunnelTestOrder,
          });
          if (!error) return "claimed";
          if (error.code === "23505") return "duplicate";
          console.warn("[rrbfy purchase] claim unavailable", error.code);
          return "unavailable";
        },
        () => fetch(
          `https://graph.facebook.com/v21.0/${pixelId}/events`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${px.access_token!}` },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(8000),
          },
        ),
        async (result) => {
          const { error } = await admin.from("meta_purchase_dispatches")
            .update({ ...result, finished_at: new Date().toISOString() })
            .match(key).eq("status", "claimed");
          if (error) console.warn("[rrbfy purchase] outcome write failed", error.code);
        },
      );
    }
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
  type WebhookConfigRow = {
    id: string;
    user_id: string;
    status: string;
    hottok: string | null;
    dashboard_id?: string | null;
  };

  // Exact matches avoid interpolating a caller-controlled token into PostgREST filter syntax.
  let config: WebhookConfigRow | null = null;
  const secretRes = await admin
    .from("webhooks_config")
    .select("id,user_id,status,hottok,dashboard_id")
    .eq("platform", platform)
    .eq("secret_token", token)
    .maybeSingle();
  if (!secretRes.error) config = secretRes.data as WebhookConfigRow | null;
  if (!config && !queryToken && !secretRes.error) {
    const headerRes = await admin
      .from("webhooks_config")
      .select("id,user_id,status,hottok,dashboard_id")
      .eq("platform", platform)
      .eq("hottok", token)
      .maybeSingle();
    if (!headerRes.error) config = headerRes.data as WebhookConfigRow | null;
  }

  if (!config || config.status !== "active") {
    return NextResponse.json(
      { ok: false, error: "Webhook inválido ou inativo." },
      { status: 401 },
    );
  }

  // Hotmart sends X-HOTMART-HOTTOK on all webhook requests.
  // The URL token is not a substitute for the configured verification header.
  if (platform === "hotmart" && config.hottok &&
      request.headers.get("x-hotmart-hottok") !== config.hottok) {
    return NextResponse.json(
      { ok: false, error: "Hottok inválido ou ausente." },
      { status: 401 },
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido." }, { status: 400 });
  }

  if (isPlatformWebhookSmokeTestPayload(platform, body)) {
    await admin.from("webhook_events").insert({
      user_id: config.user_id,
      dashboard_id: config.dashboard_id ?? null,
      platform,
      event_type: String(body.event ?? body.order_status ?? "webhook_test"),
      status: "ignored",
      error_message:
        "Teste de configuração do webhook recebido com sucesso (ignorado nas métricas de vendas).",
      payload: body,
    });
    return NextResponse.json({ ok: true, status: "webhook_test_ignored" });
  }

  const normalized = normalizePayload(platform, body);

  if (!normalized) {
    await admin.from("webhook_events").insert({
      user_id: config.user_id,
      dashboard_id: config.dashboard_id ?? null,
      platform,
      event_type: String(body.event ?? body.order_status ?? "ignored"),
      status: "ignored",
      payload: body,
    });
    return NextResponse.json({ ok: true, status: "ignored" });
  }

  type ExistingOrderRow = {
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

  // COALESCE UTMs: do not overwrite existing UTMs when an approval webhook arrives without them
  const initialExisting = await admin
    .from("sales_orders")
    .select(
      "utm_source,utm_campaign,utm_medium,utm_content,utm_term,xcod,sck,created_at,dashboard_id",
    )
    .eq("user_id", config.user_id)
    .eq("platform", platform)
    .eq("external_order_id", normalized.externalOrderId)
    .maybeSingle();

  let existingOrder = initialExisting.data as ExistingOrderRow | null;
  if (initialExisting.error?.message.includes("dashboard_id")) {
    const fb = await admin
      .from("sales_orders")
      .select("utm_source,utm_campaign,utm_medium,utm_content,utm_term,xcod,sck,created_at")
      .eq("user_id", config.user_id)
      .eq("platform", platform)
      .eq("external_order_id", normalized.externalOrderId)
      .maybeSingle();
    existingOrder = (fb.data as ExistingOrderRow | null) ?? null;
  }

  const mergedForRouting = {
    external_order_id: normalized.externalOrderId,
    platform,
    product_name: normalized.productName,
    utm_campaign: normalized.utmCampaign ?? existingOrder?.utm_campaign ?? null,
    utm_term: normalized.utmTerm ?? existingOrder?.utm_term ?? null,
    sck: normalized.sck ?? existingOrder?.sck ?? null,
    xcod: normalized.xcod ?? existingOrder?.xcod ?? null,
    dashboard_id: config.dashboard_id ?? existingOrder?.dashboard_id ?? null,
  };
  const routingCtx = await loadOrderRoutingContext(admin, config.user_id, [
    mergedForRouting,
  ]);
  const inferredDashboardId = resolveOrderDashboardId(mergedForRouting,routingCtx);
  // A webhook may never move an existing sale or write into another dashboard.
  const resolvedDashboardId = config.dashboard_id ?? null;
  if (!resolvedDashboardId || (existingOrder?.dashboard_id && existingOrder.dashboard_id!==resolvedDashboardId)
    || (!existingOrder?.dashboard_id && inferredDashboardId && inferredDashboardId!==resolvedDashboardId)) {
    await admin.from("webhook_events").insert({user_id:config.user_id,dashboard_id:resolvedDashboardId,platform,event_type:String(body.event ?? body.order_status ?? "routing_conflict"),status:"ignored",error_message:"Evento ignorado: vínculo de dashboard divergente ou ausente.",payload:body});
    return NextResponse.json({ok:true,status:"dashboard_routing_conflict"});
  }

  const orderRowBase = {
    user_id: config.user_id,
    platform,
    external_order_id: normalized.externalOrderId,
    product_name: normalized.productName,
    status: normalized.status,
    payment_method: normalized.paymentMethod,
    gross_amount: normalized.grossAmount,
    net_amount: normalized.netAmount,
    utm_source: normalized.utmSource ?? existingOrder?.utm_source ?? null,
    utm_campaign: normalized.utmCampaign ?? existingOrder?.utm_campaign ?? null,
    utm_medium: normalized.utmMedium ?? existingOrder?.utm_medium ?? null,
    utm_content: normalized.utmContent ?? existingOrder?.utm_content ?? null,
    utm_term: normalized.utmTerm ?? existingOrder?.utm_term ?? null,
    xcod: normalized.xcod ?? existingOrder?.xcod ?? null,
    sck: normalized.sck ?? existingOrder?.sck ?? null,
    created_at:
      existingOrder?.created_at ??
      normalized.occurredAt ??
      new Date().toISOString(),
  };

  const orderPayload: Record<string, unknown> = resolvedDashboardId
    ? { ...orderRowBase, dashboard_id: resolvedDashboardId }
    : { ...orderRowBase };

  let { error: upsertErr } = await admin
    .from("sales_orders")
    .upsert(orderPayload, { onConflict: "user_id,platform,external_order_id" });

  if (upsertErr && resolvedDashboardId && upsertErr.message.includes("dashboard_id")) {
    const retryRes = await admin
      .from("sales_orders")
      .upsert(orderRowBase, { onConflict: "user_id,platform,external_order_id" });
    upsertErr = retryRes.error;
  }

  const eventBase = {
    user_id: config.user_id,
    platform,
    event_type: normalized.eventType,
    status: upsertErr ? "failed" : "processed",
    error_message: upsertErr?.message ?? null,
    payload: body,
  };

  const eventPayload: Record<string, unknown> = resolvedDashboardId
    ? { ...eventBase, dashboard_id: resolvedDashboardId }
    : { ...eventBase };

  const { error: evErr } = await admin.from("webhook_events").insert(eventPayload);

  if (evErr && resolvedDashboardId && evErr.message.includes("dashboard_id")) {
    await admin.from("webhook_events").insert(eventBase);
  }

  if (upsertErr) {
    return NextResponse.json(
      { ok: false, error: upsertErr.message },
      { status: 500 },
    );
  }

  // Bind the exact tracking test only after a successful order write. Preserve the marker on later notices.
  if (resolvedDashboardId) await markTrackingTest(admin, config.user_id, {...normalized,utmTerm:orderRowBase.utm_term,utmCampaign:orderRowBase.utm_campaign,sck:orderRowBase.sck,xcod:orderRowBase.xcod}, resolvedDashboardId);

  if (shouldDispatchMetaPurchase(platform, normalized) &&
      (!config.dashboard_id || resolvedDashboardId === config.dashboard_id)) {
    await dispatchMetaCapi(admin, config.user_id, platform, {
      ...normalized,
      utmSource: orderRowBase.utm_source,
      utmCampaign: orderRowBase.utm_campaign,
      utmMedium: orderRowBase.utm_medium,
      utmContent: orderRowBase.utm_content,
      utmTerm: orderRowBase.utm_term,
      sck: orderRowBase.sck,
      xcod: orderRowBase.xcod,
    }, resolvedDashboardId);
  }

  return NextResponse.json({ ok: true, orderId: normalized.externalOrderId });
}

async function markTrackingTest(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  order: NormalizedOrder,
  dashboardId: string,
) {
  const shortId = extractTestShortId(order.utmTerm, order.sck, order.xcod);
  const isTestOrder =
    Boolean(shortId) ||
    (order.utmCampaign ?? "").startsWith("CampanhaTesteUtms") ||
    (order.sck ?? "").includes("CampanhaTesteUtms") ||
    (order.xcod ?? "").includes("CampanhaTesteUtms");
  if (!isTestOrder || !shortId) return;

  const { data: pendingTests } = await admin
    .from("tracking_tests")
    .select("id,details")
    .eq("user_id", userId)
    .eq("status", "pending")
    .eq("details->>dashboard_id", dashboardId)
    .order("created_at", { ascending: false })
    .limit(20);

  const list = pendingTests ?? [];
  const target = list.find((t) => String(t.id).toLowerCase().startsWith(shortId));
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
    .eq("id", target.id).eq("user_id",userId).eq("status","pending");
}
