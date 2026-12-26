import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  CAPI_TEST_EVENT,
  CAPI_TEST_PURCHASE,
  sendCapiTest,
  validCapiTestCode,
} from "@/lib/meta/capi-test";
import { TEST_CONFIG_ID, TEST_PIXEL_ID } from "@/lib/meta/web-event-test";
import { isOriginAuthorizedForDomains, parseAllowedDomains } from "@/lib/tracking/domains";
import {
  getTrackingSigningSecret,
  signPageTestSessionToken,
} from "@/lib/tracking/install-signature";
import { checkCapiTestRateLimit } from "@/lib/tracking/rate-limit";
import { parsePixelIds } from "@/lib/tracking/universal-pixel";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: false, error: "Supabase não configurado." }, 503);
  }
  const origin = new URL(request.url).origin;
  if (request.headers.get("origin") !== origin) {
    return reply({ ok: false, error: "Origem da solicitação inválida." }, 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return reply({ ok: false, error: "Envie JSON." }, 415);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const rate = checkCapiTestRateLimit(user.id);
  if (!rate.allowed) {
    return reply(
      {
        ok: false,
        error: `Muitas solicitações de teste em sequência. Aguarde ${rate.retryAfterSec}s e tente novamente.`,
      },
      429,
    );
  }

  const raw: unknown = await request.json().catch(() => null);
  const body =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const kind = body.kind === undefined ? "diagnostic" : String(body.kind);
  const simulatedPurchase = kind === "simulated_purchase";
  const pageSession = kind === "page_session";

  if (kind !== "diagnostic" && !simulatedPurchase && !pageSession) {
    return reply({ ok: false, error: "Tipo de teste inválido." }, 400);
  }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  const dashboardId =
    typeof body.dashboardId === "string" ? body.dashboardId.trim() : "";
  if (!uuid.test(id) || !uuid.test(dashboardId) || body.confirm !== true) {
    return reply(
      {
        ok: false,
        error: "Selecione o dashboard, o Pixel e confirme o envio de teste.",
      },
      400,
    );
  }

  const { data: dashboard, error: dashboardError } = await supabase
    .from("dashboards")
    .select("id")
    .eq("id", dashboardId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (dashboardError) {
    return reply({ ok: false, error: "Falha ao verificar o dashboard." }, 500);
  }
  if (!dashboard) {
    return reply({ ok: false, error: "Dashboard não encontrado." }, 404);
  }

  // Load pixel strictly scoped to authenticated user + active dashboard.
  // Never accept tokens or destination pixel IDs from the client.
  const fullQuery = await supabase
    .from("pixels_config")
    .select(
      "id,name,pixel_id,access_token,test_event_code,status,delivery_method,allowed_domains,is_dedicated_test",
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("dashboard_id", dashboardId)
    .eq("platform", "meta")
    .maybeSingle();

  let pixel = fullQuery.data as Record<string, unknown> | null;
  if (
    fullQuery.error &&
    (fullQuery.error.code === "42703" || fullQuery.error.code === "PGRST204")
  ) {
    const legacy = await supabase
      .from("pixels_config")
      .select("id,name,pixel_id,access_token,test_event_code,status,delivery_method")
      .eq("id", id)
      .eq("user_id", user.id)
      .eq("dashboard_id", dashboardId)
      .eq("platform", "meta")
      .maybeSingle();
    pixel = (legacy.data as Record<string, unknown> | null) ?? null;
  } else if (fullQuery.error) {
    return reply({ ok: false, error: "Falha ao consultar o Pixel." }, 500);
  }

  if (!pixel) {
    return reply({ ok: false, error: "Pixel não encontrado neste dashboard." }, 404);
  }
  if (pixel.status !== "active" || pixel.delivery_method === "browser") {
    return reply(
      { ok: false, error: "Ative o Pixel e o envio pelo servidor (CAPI)." },
      409,
    );
  }

  // Ephemeral test_event_code from the test panel is used ONLY for this request
  // and NEVER saved back into pixels_config.
  const ephemeralCode =
    typeof body.testEventCode === "string" ? body.testEventCode.trim() : "";
  const code = ephemeralCode || String(pixel.test_event_code ?? "").trim();
  const token = String(pixel.access_token ?? "").trim();
  const pixelIds = parsePixelIds(String(pixel.pixel_id ?? ""));
  const pixelId = pixelIds[0] ?? String(pixel.pixel_id ?? "").trim();

  if (!validCapiTestCode(code)) {
    return reply(
      {
        ok: false,
        error:
          "Informe um código de evento de teste válido da Meta (ex.: TEST3223).",
      },
      400,
    );
  }
  if (!token || !/^\d{5,32}$/.test(pixelId)) {
    return reply(
      {
        ok: false,
        error:
          "Configure um ID de Pixel Meta válido e o Token CAPI antes de executar o teste.",
      },
      400,
    );
  }

  if (simulatedPurchase && (id !== TEST_CONFIG_ID || pixelId !== TEST_PIXEL_ID)) {
    return reply(
      {
        ok: false,
        error: "Purchase simulado disponível somente no pixel de teste dedicado.",
      },
      403,
    );
  }

  // Flow 2: Temporary page tracking test session (PageView + InitiateCheckout real test)
  if (pageSession) {
    const rawPageUrl =
      typeof body.pageUrl === "string" ? body.pageUrl.trim() : "";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawPageUrl);
    } catch {
      return reply(
        { ok: false, error: "Informe uma URL HTTPS válida da página a testar." },
        400,
      );
    }
    const isLocal = targetUrl.hostname === "localhost";
    if (!isLocal && targetUrl.protocol !== "https:") {
      return reply(
        { ok: false, error: "A página de teste deve usar HTTPS." },
        400,
      );
    }

    const { domains: allowedDomains } = parseAllowedDomains(pixel.allowed_domains);
    if (
      allowedDomains.length > 0 &&
      !isOriginAuthorizedForDomains(targetUrl.origin, allowedDomains)
    ) {
      return reply(
        {
          ok: false,
          error: `O domínio "${targetUrl.hostname}" não está na lista de domínios autorizados deste Pixel. Adicione-o antes de testar.`,
        },
        403,
      );
    }

    const secret = getTrackingSigningSecret();
    if (!secret) {
      return reply(
        { ok: false, error: "Segredo de assinatura indisponível no servidor." },
        503,
      );
    }

    const sessionId = randomUUID();
    const ttlSec = 900; // 15 minutes
    const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();
    const sessionToken = signPageTestSessionToken(
      {
        sessionId,
        configId: id,
        dashboardId,
        userId: user.id,
        pixelId,
        testEventCode: code,
        targetOrigin: targetUrl.origin,
        ttlSec,
      },
      secret,
    );

    targetUrl.searchParams.set("rrbfy_test_session", sessionToken);

    return reply({
      ok: true,
      kind: "page_session",
      sessionId,
      pixelId,
      pixelName: String(pixel.name ?? pixelId),
      targetOrigin: targetUrl.origin,
      testPageUrl: targetUrl.toString(),
      expiresAt,
      testCodeAppliedTemporarily: true,
      savedToPixelConfig: false,
    });
  }

  // Flow 1: Controlled CAPI connection test (RRBFYDiagnostic) or dedicated simulated Purchase
  const userAgent = request.headers.get("user-agent") ?? "";
  if (!userAgent.trim()) {
    return reply({ ok: false, error: "Abra este teste pelo navegador." }, 400);
  }

  const eventName = simulatedPurchase ? CAPI_TEST_PURCHASE : CAPI_TEST_EVENT;
  const result = await sendCapiTest({
    pixelId,
    accessToken: token,
    testEventCode: code,
    sourceUrl: origin + "/integracoes",
    userAgent,
    simulatedPurchase,
  });

  // Record sanitized diagnostic event in pixel_event_logs (never persists test_event_code to pixel config)
  try {
    const { createAdminClient, isAdminConfigured } = await import("@/lib/supabase/admin");
    if (isAdminConfigured && result.eventId) {
      const admin = createAdminClient();
      await admin.from("pixel_event_logs").upsert(
        {
          user_id: user.id,
          dashboard_id: dashboardId,
          pixel_config_id: id,
          pixel_id: pixelId,
          event_name: eventName,
          event_id: result.eventId,
          channel: "server",
          delivery_status:
            result.status === "accepted"
              ? "accepted"
              : result.status === "rejected"
                ? "rejected"
                : "unavailable",
          is_test: true,
          source_domain: new URL(origin).hostname,
          http_status: result.httpStatus ?? null,
          events_received: result.eventsReceived ?? null,
          meta_error_code: result.metaCode ?? null,
          meta_error_subcode: result.metaSubcode ?? null,
          fbtrace_id: result.traceId ?? null,
          diagnostic_note: simulatedPurchase
            ? "Purchase simulado (R$ 0,00) em pixel de teste dedicado."
            : "Teste isolado de conexão CAPI (não comprova funcionamento completo da página).",
        },
        {
          onConflict: "pixel_config_id,pixel_id,event_name,event_id,channel",
          ignoreDuplicates: true,
        },
      );
    }
  } catch {
    // Graceful if migration 013 isn't applied yet.
  }

  return reply({
    ok: true,
    kind,
    result,
    pixelId,
    pixelName: String(pixel.name ?? pixelId),
    eventName,
    origin: "server",
    savedToPixelConfig: false,
    checkedAt: new Date().toISOString(),
  });
}
