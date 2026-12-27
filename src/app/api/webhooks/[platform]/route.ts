import { WEBHOOK_TEST_MESSAGE } from "@/lib/tracking/test-receipts";
import { stampWebhookTest } from "@/lib/tracking/webhook-test-proof";
import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import {
  extractAttributionContextToken,
  extractTestShortId,
} from "@/lib/tracking/sck";
import { sendPurchaseOnce } from "@/lib/webhooks/purchase-delivery";
import { verifiedCheckoutTestContext } from "@/lib/tracking/checkout-test-context";
import {
  buildPurchaseCapiPayload,
  isFunnelTestOrder as detectFunnelTestOrder,
  resolveAttributionContextForOrder,
  selectAuthorizedPixelsForOrder,
  type AttributionContextRow,
  type PurchasePixelCandidate,
  type VerifiedPurchaseContext,
} from "@/lib/webhooks/purchase-capi";
import { loadPixelSecretsForConfigIds } from "@/lib/tracking/pixel-secrets";
import { resolvePixelDestinations } from "@/lib/tracking/universal-pixel";
import { META_GRAPH_VERSION } from "@/lib/tracking/meta-capi-client";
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

async function loadCandidatePixels(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  resolvedDashboardId: string,
): Promise<PurchasePixelCandidate[] | null> {
  let rows: PurchasePixelCandidate[] | null = null;
  const full = await admin
    .from("pixels_config")
    .select(
      "id,pixel_id,product_name,test_event_code,dashboard_id,delivery_method,purchase_send_mode,purchase_value_mode,validated_pixel_ids,is_dedicated_test,status",
    )
    .eq("user_id", userId)
    .eq("platform", "meta")
    .eq("status", "active")
    .eq("dashboard_id", resolvedDashboardId);

  if (!full.error) {
    rows = (full.data ?? []) as PurchasePixelCandidate[];
  } else if (full.error.code === "42703" || full.error.code === "PGRST204") {
    const legacy = await admin
      .from("pixels_config")
      .select(
        "id,pixel_id,product_name,test_event_code,dashboard_id,delivery_method,purchase_send_mode,purchase_value_mode,status",
      )
      .eq("user_id", userId)
      .eq("platform", "meta")
      .eq("status", "active")
      .eq("dashboard_id", resolvedDashboardId);
    if (!legacy.error) {
      rows = ((legacy.data ?? []) as PurchasePixelCandidate[]).map((row) => ({
        ...row,
        validated_pixel_ids: [],
        is_dedicated_test: false,
      }));
    }
  }

  if (!rows) {
    console.warn("[rrbfy purchase] pixel lookup failed", full.error?.code);
    return null;
  }

  const secretsMap = await loadPixelSecretsForConfigIds(
    rows.map((r) => r.id),
    userId,
  );
  return rows.map((row) => {
    const sec = secretsMap.get(row.id);
    return {
      ...row,
      access_token: sec?.sharedAccessToken ?? null,
      pixel_credentials: sec?.pixelCredentials ?? [],
    };
  });
}

async function logPurchaseEventSafe(
  admin: ReturnType<typeof createAdminClient>,
  row: {
    user_id: string;
    dashboard_id: string;
    pixel_config_id: string;
    pixel_id: string;
    event_id: string;
    delivery_status:
      | "accepted"
      | "rejected"
      | "unavailable"
      | "inconclusive"
      | "duplicate"
      | "ambiguous_blocked"
      | "expired_window";
    is_test: boolean;
    http_status?: number | null;
    events_received?: number | null;
    diagnostic_note?: string;
  },
) {
  try {
    await admin.from("pixel_event_logs").upsert(
      {
        user_id: row.user_id,
        dashboard_id: row.dashboard_id,
        pixel_config_id: row.pixel_config_id,
        pixel_id: row.pixel_id,
        event_name: "Purchase",
        event_id: row.event_id,
        channel: "server",
        delivery_status: row.delivery_status,
        is_test: row.is_test,
        http_status: row.http_status ?? null,
        events_received: row.events_received ?? null,
        diagnostic_note: row.diagnostic_note ?? null,
      },
      { onConflict: "pixel_config_id,pixel_id,event_name,event_id,channel", ignoreDuplicates: true },
    );
  } catch {
    // Graceful when migration 013 is not yet applied.
  }
}

async function dispatchMetaCapi(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  platform: WebhookPlatform,
  order: NormalizedOrder,
  resolvedDashboardId: string | null,
) {
  if (!resolvedDashboardId || order.status !== "approved") return;

  const pixels = await loadCandidatePixels(admin, userId, resolvedDashboardId);
  if (!pixels || pixels.length === 0) return;

  const isTestOrder = detectFunnelTestOrder(order);

  // Look up server-verified attribution context (`rctx_...`) for real orders
  let verifiedContext: VerifiedPurchaseContext | null = null;
  let verifiedContextPixelConfigId: string | null = null;

  if (!isTestOrder) {
    const ctxToken = extractAttributionContextToken(order.contextToken, order.sck, order.xcod, order.utmSource);
    if (ctxToken) {
      try {
        const { data: ctxRows } = await admin
          .from("tracking_attribution_contexts")
          .select("pixel_config_id,source_url,fbp,fbc,client_ip_address,client_user_agent,expires_at,updated_at")
          .eq("user_id", userId)
          .eq("dashboard_id", resolvedDashboardId)
          .eq("context_token", ctxToken)
          .order("updated_at", { ascending: false })
          .limit(20);
        const ctxResolution = resolveAttributionContextForOrder({
          rows: Array.isArray(ctxRows) ? (ctxRows as AttributionContextRow[]) : [],
          pixels,
          orderProductName: order.productName,
          resolvedDashboardId,
        });
        if (ctxResolution.kind === "ambiguous") {
          console.warn("[rrbfy purchase] ambiguous_shared_context", {
            dashboardId: resolvedDashboardId,
            orderId: order.externalOrderId,
            candidateCount: ctxResolution.candidates.length,
          });
          for (const c of ctxResolution.candidates) {
            const firstId = c.pixel_id.split(",")[0]?.trim() || "unknown";
            await logPurchaseEventSafe(admin, {
              user_id: userId,
              dashboard_id: resolvedDashboardId,
              pixel_config_id: c.id,
              pixel_id: firstId,
              event_id: `rrbfy_${order.externalOrderId}`,
              delivery_status: "ambiguous_blocked",
              is_test: false,
              diagnostic_note:
                "Envio bloqueado: múltiplos pixels ativos compartilham este contexto de atribuição sem diferenciação de produto.",
            });
          }
          return;
        }
        if (ctxResolution.kind === "resolved") {
          verifiedContextPixelConfigId = ctxResolution.pixelConfigId;
          verifiedContext = ctxResolution.context;
        }
      } catch {
        // Graceful when migration 013 is not yet applied.
      }
    }
  } else {
    const testShortId = extractTestShortId(order.utmTerm, order.sck, order.xcod);
    if (platform === "hotmart" && testShortId) {
      const { data: tests } = await admin
        .from("tracking_tests")
        .select("id,test_url,details")
        .eq("user_id", userId)
        .eq("platform", "hotmart")
        .eq("details->>dashboard_id", resolvedDashboardId)
        .eq("details->>order_id",order.externalOrderId)
        .limit(5);
      const matched = (tests ?? []).find((t) =>
        String(t.id).slice(0, 8).toLowerCase() === testShortId,
      );
      if (matched) {
        const checked = verifiedCheckoutTestContext(
          (matched.details as Record<string, unknown>)?.checkout_context,
          matched.test_url,
          matched.id,
          testShortId,
        );
        if (checked) {
          verifiedContext = {
            source_url: checked.source_url,
            user_agent: checked.user_agent,
          };
        }
      }
    }
  }

  const selection = selectAuthorizedPixelsForOrder({
    pixels,
    orderProductName: order.productName,
    resolvedDashboardId,
    isTestOrder,
    verifiedContextPixelConfigId,
  });

  if (selection.kind === "none") return;

  if (selection.kind === "ambiguous") {
    console.warn("[rrbfy purchase] ambiguous_pixel_mapping", {
      dashboardId: resolvedDashboardId,
      orderId: order.externalOrderId,
      candidateCount: selection.candidates.length,
    });
    for (const c of selection.candidates) {
      const firstId = c.pixel_id.split(",")[0]?.trim() || "unknown";
      await logPurchaseEventSafe(admin, {
        user_id: userId,
        dashboard_id: resolvedDashboardId,
        pixel_config_id: c.id,
        pixel_id: firstId,
        event_id: `rrbfy_${order.externalOrderId}`,
        delivery_status: "ambiguous_blocked",
        is_test: isTestOrder,
        diagnostic_note:
          "Envio bloqueado: múltiplos pixels ativos sem produto específico neste dashboard. Configure o nome do produto em cada pixel.",
      });
    }
    return;
  }

  const legacy = await admin
    .from("meta_purchase_dispatches")
    .select("pixel_id")
    .eq("user_id", userId)
    .eq("platform", platform)
    .eq("external_order_id", order.externalOrderId)
    .eq("pixel_id", "__legacy__")
    .maybeSingle();
  if (legacy.error || legacy.data) return; // Fail closed; historical deliveries were not verifiable.

  const emailHash = order.customerEmail
    ? await sha256Hex(order.customerEmail)
    : undefined;

  for (const px of selection.pixels) {
    const body = buildPurchaseCapiPayload({
      order,
      pixel: px,
      isTestOrder,
      emailHash,
      verifiedContext,
    });

    const destinations = resolvePixelDestinations(px);

    if (!body) {
      for (const dest of destinations) {
        await logPurchaseEventSafe(admin, {
          user_id: userId,
          dashboard_id: resolvedDashboardId,
          pixel_config_id: px.id,
          pixel_id: dest.pixelId,
          event_id: `rrbfy_${order.externalOrderId}`,
          delivery_status: "expired_window",
          is_test: isTestOrder,
          diagnostic_note:
            "Compra fora da janela oficial de 7 dias da Meta CAPI; data original não foi alterada.",
        });
      }
      continue;
    }

    for (const dest of destinations) {
      if (!dest.accessToken) continue;
      const key = {
        user_id: userId,
        platform,
        external_order_id: order.externalOrderId,
        pixel_id: dest.pixelId,
      };
      const outcome = await sendPurchaseOnce(
        async () => {
          const { error } = await admin.from("meta_purchase_dispatches").insert({
            ...key,
            dashboard_id: resolvedDashboardId,
            status: "claimed",
            test_mode: isTestOrder,
          });
          if (!error) return "claimed";
          if (error.code === "23505") return "duplicate";
          console.warn("[rrbfy purchase] claim unavailable", error.code);
          return "unavailable";
        },
        () =>
          fetch(
            `https://graph.facebook.com/${META_GRAPH_VERSION}/${dest.pixelId}/events`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${dest.accessToken!}`,
              },
              body: JSON.stringify(body),
              signal: AbortSignal.timeout(8000),
            },
          ),
        async (result) => {
          const { error } = await admin
            .from("meta_purchase_dispatches")
            .update({ ...result, finished_at: new Date().toISOString() })
            .match(key)
            .eq("status", "claimed");
          if (error) {
            console.warn("[rrbfy purchase] outcome write failed", error.code);
          }
          await logPurchaseEventSafe(admin, {
            user_id: userId,
            dashboard_id: resolvedDashboardId,
            pixel_config_id: px.id,
            pixel_id: dest.pixelId,
            event_id: `rrbfy_${order.externalOrderId}`,
            delivery_status:
              result.status === "sent"
                ? "accepted"
                : result.status === "rejected"
                  ? "rejected"
                  : "unavailable",
            is_test: isTestOrder,
            http_status: result.http_status,
            events_received: result.events_received,
            diagnostic_note:
              selection.reason === "context_match"
                ? "Contexto de navegação verificado no servidor anexado."
                : undefined,
          });
        },
      );
      if (outcome === "duplicate") {
        await logPurchaseEventSafe(admin, {
          user_id: userId,
          dashboard_id: resolvedDashboardId,
          pixel_config_id: px.id,
          pixel_id: dest.pixelId,
          event_id: `rrbfy_${order.externalOrderId}`,
          delivery_status: "duplicate",
          is_test: isTestOrder,
          diagnostic_note: "Purchase já processado anteriormente (idempotência).",
        });
      }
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
    const eventType = String(body.event ?? body.order_status ?? "webhook_test");
    const receipt = stampWebhookTest(body, config.id, eventType);
    if (!receipt) return NextResponse.json({ok:false,error:"Confirmação de teste indisponível."},{status:503});
    const { error: receiptError } = await admin.from("webhook_events").insert({
      user_id: config.user_id,
      dashboard_id: config.dashboard_id ?? null,
      platform,
      event_type: eventType,
      status: "ignored",
      error_message: WEBHOOK_TEST_MESSAGE,
      payload: receipt,
    });
    if (receiptError) return NextResponse.json({ ok: false, error: "Não foi possível registrar o recibo de teste." }, { status: 503 });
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
  const resolvedDashboardId = resolveOrderDashboardId(
    mergedForRouting,
    routingCtx,
  );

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
