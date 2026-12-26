import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import {
  isOriginAuthorizedForDomains,
  parseAllowedDomains,
  extractDomainFromUrl,
} from "@/lib/tracking/domains";
import {
  getTrackingSigningSecret,
  signInstallToken,
  verifyInstallToken,
} from "@/lib/tracking/install-signature";
import { loadPixelSecrets } from "@/lib/tracking/pixel-secrets";
import { checkDistributedWebEventRateLimit } from "@/lib/tracking/rate-limit";
import { resolveServerTestSession } from "@/lib/tracking/test-sessions";
import {
  buildUniversalPixelScript,
  dispatchUniversalWebEvent,
  isValidDeliveryMode,
  isWebEventRuleEnabled,
  parsePixelIds,
  parseWebEventPayload,
  resolvePixelDestinations,
  type AllowedWebEvent,
  type UniversalPixelConfig,
} from "@/lib/tracking/universal-pixel";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAYLOAD_BYTES = 4096;

type PixelDbRow = UniversalPixelConfig & {
  user_id?: string | null;
  dashboard_id?: string | null;
  connection_status?: string | null;
  validated_pixel_ids?: string[] | null;
};

function corsHeaders(allowedOrigin: string | null): Record<string, string> {
  const base: Record<string, string> = {
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (allowedOrigin) {
    base["Access-Control-Allow-Origin"] = allowedOrigin;
    base["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    base["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return base;
}

function jsonReply(
  body: Record<string, unknown>,
  status: number,
  allowedOrigin: string | null,
) {
  return NextResponse.json(body, {
    status,
    headers: corsHeaders(allowedOrigin),
  });
}

function diagnosticScript(reason: string): NextResponse {
  return new NextResponse(
    `/* rrbfy pixel: ${reason} */\n(function(){try{if(typeof console!=='undefined'&&console.warn)console.warn('[RRBFY pixel]',${JSON.stringify(reason)});}catch(_e){}})();`,
    {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "private, no-store",
        Vary: "Origin, Referer",
      },
    },
  );
}

async function loadPixelConfig(
  configId: string,
): Promise<{ data: PixelDbRow | null; reason: string; schemaLegacy: boolean }> {
  const admin = createAdminClient();
  let row: PixelDbRow | null = null;
  let schemaLegacy = false;

  const full = await admin
    .from("pixels_config")
    .select(
      "id,user_id,dashboard_id,pixel_id,status,delivery_method,allowed_domains,validated_pixel_ids,ic_enabled,ic_rule_type,ic_button_text,lead_enabled,lead_rule_type,lead_rule_value,atc_enabled,atc_rule_type,atc_rule_value,is_dedicated_test,test_event_code,connection_status",
    )
    .eq("id", configId)
    .eq("platform", "meta")
    .maybeSingle();

  if (!full.error) {
    if (!full.data) return { data: null, reason: "config_not_found", schemaLegacy: false };
    row = full.data as PixelDbRow;
  } else if (full.error.code === "42703" || full.error.code === "PGRST204") {
    schemaLegacy = true;
    const mid = await admin
      .from("pixels_config")
      .select(
        "id,user_id,dashboard_id,pixel_id,status,delivery_method,allowed_domains,ic_enabled,ic_rule_type,ic_button_text,lead_enabled,lead_rule_type,lead_rule_value,atc_enabled,atc_rule_type,atc_rule_value,is_dedicated_test,test_event_code,connection_status",
      )
      .eq("id", configId)
      .eq("platform", "meta")
      .maybeSingle();

    if (!mid.error) {
      if (!mid.data) return { data: null, reason: "config_not_found", schemaLegacy: true };
      row = { ...(mid.data as PixelDbRow), validated_pixel_ids: [] };
    } else if (mid.error.code === "42703" || mid.error.code === "PGRST204") {
      const legacy = await admin
        .from("pixels_config")
        .select(
          "id,user_id,dashboard_id,pixel_id,status,delivery_method,ic_enabled,ic_rule_type,ic_button_text,lead_enabled,atc_enabled,test_event_code",
        )
        .eq("id", configId)
        .eq("platform", "meta")
        .maybeSingle();
      if (!legacy.error) {
        if (!legacy.data) return { data: null, reason: "config_not_found", schemaLegacy: true };
        row = {
          ...(legacy.data as PixelDbRow),
          allowed_domains: [],
          validated_pixel_ids: [],
          is_dedicated_test: false,
          lead_rule_type: "form_submit",
          lead_rule_value: null,
          atc_rule_type: "css_selector",
          atc_rule_value: null,
        };
      }
    }
  }

  if (!row) {
    console.warn("[rrbfy pixel] config_query_failed", full.error?.code);
    return { data: null, reason: "database_query_failed", schemaLegacy };
  }

  // Load CAPI secrets exclusively from server-only pixel_secrets (with pre-014 fallback).
  const secret = await loadPixelSecrets(row.id, row.user_id ?? undefined);
  row.access_token = secret.sharedAccessToken;
  row.pixel_credentials = secret.pixelCredentials;

  return { data: row, reason: "ok", schemaLegacy };
}

function getClientIp(request: Request): string {
  return (
    request.headers.get("x-vercel-forwarded-for") ??
    request.headers.get("x-forwarded-for") ??
    ""
  )
    .split(",")[0]
    .trim();
}

function mapDispatchToLogStatus(
  status: string,
): "accepted" | "rejected" | "rate_limited" | "unavailable" | "inconclusive" | "duplicate" {
  if (status === "accepted") return "accepted";
  if (status === "duplicate") return "duplicate";
  if (status === "rate_limited") return "rate_limited";
  if (status === "auth_rejected" || status === "validation_error" || status === "missing_credential") {
    return "rejected";
  }
  return "inconclusive";
}

async function logPixelEventSafe(
  admin: ReturnType<typeof createAdminClient>,
  row: {
    user_id: string;
    dashboard_id: string | null;
    pixel_config_id: string;
    pixel_id: string;
    event_name: string;
    event_id: string;
    channel: "browser" | "server";
    delivery_status: string;
    is_test: boolean;
    test_session_id?: string | null;
    source_domain: string | null;
    http_status?: number;
    events_received?: number;
    meta_error_code?: number;
    meta_error_subcode?: number;
    fbtrace_id?: string;
    diagnostic_note?: string;
  },
) {
  const baseRow = {
    user_id: row.user_id,
    dashboard_id: row.dashboard_id,
    pixel_config_id: row.pixel_config_id,
    pixel_id: row.pixel_id,
    event_name: row.event_name,
    event_id: row.event_id,
    channel: row.channel,
    delivery_status: row.delivery_status,
    is_test: row.is_test,
    source_domain: row.source_domain,
    http_status: row.http_status ?? null,
    events_received: row.events_received ?? null,
    meta_error_code: row.meta_error_code ?? null,
    meta_error_subcode: row.meta_error_subcode ?? null,
    fbtrace_id: row.fbtrace_id ?? null,
    diagnostic_note: row.diagnostic_note ?? null,
  };
  try {
    const { error } = await admin.from("pixel_event_logs").upsert(
      {
        ...baseRow,
        test_session_id: row.test_session_id ?? null,
      },
      { onConflict: "pixel_config_id,pixel_id,event_name,event_id,channel", ignoreDuplicates: true },
    );
    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      await admin.from("pixel_event_logs").upsert(baseRow, {
        onConflict: "pixel_config_id,pixel_id,event_name,event_id,channel",
        ignoreDuplicates: true,
      });
    }
  } catch {
    // Graceful when migration 013/014 has not yet been applied in remote DB.
  }
}

async function persistAttributionContextSafe(
  admin: ReturnType<typeof createAdminClient>,
  input: {
    contextToken: string;
    userId: string;
    dashboardId: string;
    pixelConfigId: string;
    sourceUrl: string;
    sourceDomain: string;
    fbp: string | null;
    fbc: string | null;
    clientIp: string;
    userAgent: string;
  },
) {
  try {
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    // Insert scoped by (pixel_config_id, context_token). Never overwrite ownership of another config/user/dashboard.
    const { error } = await admin
      .from("tracking_attribution_contexts")
      .upsert(
        {
          context_token: input.contextToken,
          user_id: input.userId,
          dashboard_id: input.dashboardId,
          pixel_config_id: input.pixelConfigId,
          source_url: input.sourceUrl,
          source_domain: input.sourceDomain,
          fbp: input.fbp,
          fbc: input.fbc,
          client_ip_address: input.clientIp || null,
          client_user_agent: input.userAgent.slice(0, 512) || null,
          updated_at: new Date().toISOString(),
          expires_at: expiresAt,
        },
        { onConflict: "pixel_config_id,context_token" },
      );
    if (error && error.code === "42P10") {
      // Pre-014 unique index fallback: insert-only so existing row owner can never be overwritten.
      await admin.from("tracking_attribution_contexts").insert({
        context_token: input.contextToken,
        user_id: input.userId,
        dashboard_id: input.dashboardId,
        pixel_config_id: input.pixelConfigId,
        source_url: input.sourceUrl,
        source_domain: input.sourceDomain,
        fbp: input.fbp,
        fbc: input.fbc,
        client_ip_address: input.clientIp || null,
        client_user_agent: input.userAgent.slice(0, 512) || null,
        updated_at: new Date().toISOString(),
        expires_at: expiresAt,
      });
    }
  } catch {
    // Graceful when migration 013/014 has not yet been applied in remote DB.
  }
}

/**
 * OPTIONS /api/pixel.js?id=<CONFIG_UUID>
 * Restricted CORS preflight: only reflects Origins explicitly authorized for the
 * pixel configuration (never `*`).
 */
export async function OPTIONS(request: Request) {
  const url = new URL(request.url);
  const configId = url.searchParams.get("id")?.trim() ?? "";
  const origin = request.headers.get("origin")?.trim() ?? "";
  if (!UUID_RE.test(configId) || !origin || !isAdminConfigured) {
    return new NextResponse(null, { status: 403 });
  }

  const { data: px } = await loadPixelConfig(configId);
  if (!px || px.status !== "active") {
    return new NextResponse(null, { status: 403 });
  }

  const { domains } = parseAllowedDomains(px.allowed_domains);
  const isAuthorizedDomain =
    domains.length > 0 && isOriginAuthorizedForDomains(origin, domains);
  // Allow preflight for page test sessions (POST strictly verifies HMAC session token).
  const allowTestPreflight =
    origin.startsWith("https://") || origin.startsWith("http://localhost");
  if (!isAuthorizedDomain && !allowTestPreflight) {
    return new NextResponse(null, { status: 403 });
  }

  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(origin),
  });
}

/**
 * POST /api/pixel.js?id=<CONFIG_UUID>
 * Universal, secure server-side CAPI web event ingress for ANY active RRBFY pixel.
 * Validates active config, authorized domain or signed page-test session, HMAC install
 * token, payload schema/size, event allowlist, rate limit, and durable deduplication.
 * Never exposes tokens, PII or raw Graph API error messages.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const configId = url.searchParams.get("id")?.trim() ?? "";
  const origin = request.headers.get("origin")?.trim() ?? "";

  if (!UUID_RE.test(configId)) {
    return jsonReply({ ok: false, status: "invalid_configuration" }, 400, null);
  }
  if (!isAdminConfigured) {
    return jsonReply({ ok: false, status: "unavailable" }, 503, null);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return jsonReply({ ok: false, status: "invalid_request" }, 415, null);
  }

  const rawText = await request.text().catch(() => "");
  if (!rawText || rawText.length > MAX_PAYLOAD_BYTES) {
    return jsonReply({ ok: false, status: "invalid_request" }, 413, null);
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    return jsonReply({ ok: false, status: "invalid_request" }, 400, null);
  }

  const event = parseWebEventPayload(rawBody);
  if (!event) {
    return jsonReply({ ok: false, status: "invalid_event_or_payload" }, 400, null);
  }

  const sourceOrigin = event.sanitizedSourceUrl.origin;
  if (origin && origin !== sourceOrigin) {
    return jsonReply({ ok: false, status: "origin_mismatch" }, 403, null);
  }

  const { data: px, reason } = await loadPixelConfig(configId);
  if (!px || px.status !== "active") {
    return jsonReply({ ok: false, status: "inactive_or_not_found", reason }, 404, null);
  }

  const signingSecret = getTrackingSigningSecret();
  if (!signingSecret) {
    return jsonReply({ ok: false, status: "unavailable" }, 503, null);
  }

  // Verify either an authorized temporary server-side test session OR an authorized production domain + installToken.
  let testSession: {
    id: string;
    pixelId: string;
    targetOrigin: string;
    testEventCode: string;
  } | null = null;
  let testSessionStatus: string | null = null;

  if (event.testSession) {
    const resolved = await resolveServerTestSession({
      opaqueKey: event.testSession,
      expectedConfigId: px.id,
      expectedOrigin: origin || sourceOrigin,
      expectedUserId: px.user_id ?? null,
      expectedDashboardId: px.dashboard_id ?? null,
    });
    if (resolved.status === "valid") {
      testSession = {
        id: resolved.session.id,
        pixelId: resolved.session.pixelId,
        targetOrigin: resolved.session.targetOrigin,
        testEventCode: resolved.session.testEventCode,
      };
    } else {
      testSessionStatus = resolved.status;
      const errCorsOrigin =
        origin && (origin.startsWith("https://") || origin.startsWith("http://localhost"))
          ? origin
          : null;
      return jsonReply(
        {
          ok: false,
          error: "invalid_test_session",
          status: "invalid_test_session",
          sessionStatus: testSessionStatus,
        },
        403,
        errCorsOrigin,
      );
    }
  }

  const { domains: allowedDomains } = parseAllowedDomains(px.allowed_domains);
  let authorizedOrigin: string | null = null;

  if (testSession) {
    authorizedOrigin = testSession.targetOrigin;
  } else {
    if (!signingSecret) {
      return jsonReply({ ok: false, status: "unavailable" }, 503, null);
    }
    const candidateOrigin = origin || sourceOrigin;
    if (
      allowedDomains.length === 0 ||
      !isOriginAuthorizedForDomains(candidateOrigin, allowedDomains)
    ) {
      return jsonReply({ ok: false, status: "unauthorized_domain" }, 403, null);
    }
    if (
      !event.installToken ||
      !verifyInstallToken(
        event.installToken,
        { configId: px.id, allowedDomains },
        signingSecret,
      )
    ) {
      return jsonReply({ ok: false, status: "invalid_install_token" }, 403, null);
    }
    authorizedOrigin = candidateOrigin;
  }

  const clientIp = getClientIp(request);
  const rate = await checkDistributedWebEventRateLimit(clientIp, px.id, event.eventName);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, status: "rate_limited", retryAfterSec: rate.retryAfterSec },
      {
        status: 429,
        headers: {
          ...corsHeaders(authorizedOrigin),
          "Retry-After": String(rate.retryAfterSec),
        },
      },
    );
  }

  const admin = createAdminClient();
  const sourceDomain = extractDomainFromUrl(event.sanitizedSourceUrl.href);
  const pixelIds = parsePixelIds(px.pixel_id);

  // ScriptLoaded heartbeat (only used during active test session to separate script-loaded vs events-accepted)
  if (event.eventName === "ScriptLoaded") {
    if (!testSession || !px.user_id) {
      return jsonReply({ ok: true, status: "ignored" }, 200, authorizedOrigin);
    }
    await logPixelEventSafe(admin, {
      user_id: px.user_id,
      dashboard_id: px.dashboard_id ?? null,
      pixel_config_id: px.id,
      pixel_id: testSession.pixelId || pixelIds[0] || "unknown",
      event_name: "ScriptLoaded",
      event_id: event.eventId,
      channel: "browser",
      delivery_status: "captured",
      is_test: true,
      test_session_id: testSession.id,
      source_domain: sourceDomain,
      diagnostic_note: "Script universal carregado na página de teste.",
    });
    return jsonReply(
      { ok: true, status: "recorded", sessionPixelId: testSession.pixelId },
      200,
      authorizedOrigin,
    );
  }

  // Independent BrowserTelemetry reported ONLY when fbq('trackSingle', ...) actually executed
  // during an authorized test session — NEVER forwarded to Meta CAPI.
  if (event.eventName === "BrowserTelemetry" && event.reportedEventName) {
    if (!testSession || !px.user_id) {
      return jsonReply({ ok: false, status: "forbidden" }, 403, authorizedOrigin);
    }
    // Strictly reject telemetry reporting a Pixel ID different from the session's authorized destination!
    if (event.pixelId && event.pixelId !== testSession.pixelId) {
      return jsonReply(
        { ok: false, status: "pixel_id_mismatch" },
        403,
        authorizedOrigin,
      );
    }
    const targetPid = testSession.pixelId || pixelIds[0] || "unknown";
    await logPixelEventSafe(admin, {
      user_id: px.user_id,
      dashboard_id: px.dashboard_id ?? null,
      pixel_config_id: px.id,
      pixel_id: targetPid,
      event_name: event.reportedEventName,
      event_id: event.eventId,
      channel: "browser",
      delivery_status: "captured",
      is_test: true,
      test_session_id: testSession.id,
      source_domain: sourceDomain,
      diagnostic_note:
        "Executado no navegador (fbq trackSingle — não confirma recebimento na Meta).",
    });
    return jsonReply(
      {
        ok: true,
        status: "captured",
        eventId: event.eventId,
        sessionPixelId: testSession.pixelId,
      },
      200,
      authorizedOrigin,
    );
  }

  const webEventName = event.eventName as AllowedWebEvent;
  if (!isValidDeliveryMode(px.delivery_method) || px.delivery_method === "browser") {
    return jsonReply(
      { ok: false, status: "server_delivery_disabled" },
      409,
      authorizedOrigin,
    );
  }
  if (!isWebEventRuleEnabled(px, webEventName)) {
    return jsonReply({ ok: false, status: "event_rule_disabled" }, 409, authorizedOrigin);
  }

  // Save legitimate first-party attribution context for future Purchase enrichment (only in non-test traffic)
  const userAgent = request.headers.get("user-agent") ?? "";
  if (
    !testSession &&
    event.contextToken &&
    px.user_id &&
    px.dashboard_id
  ) {
    await persistAttributionContextSafe(admin, {
      contextToken: event.contextToken,
      userId: px.user_id,
      dashboardId: px.dashboard_id,
      pixelConfigId: px.id,
      sourceUrl: event.sanitizedSourceUrl.href,
      sourceDomain: sourceDomain ?? "",
      fbp: event.fbp,
      fbc: event.fbc,
      clientIp,
      userAgent,
    });
  }

  const allDestinations = resolvePixelDestinations(px);
  const destinations = testSession
    ? allDestinations.filter((d) => d.pixelId === testSession.pixelId)
    : allDestinations;

  if (!destinations.length) {
    return jsonReply(
      { ok: false, status: "no_destination_configured" },
      409,
      authorizedOrigin,
    );
  }

  // Production traffic NEVER uses a leftover test_event_code!
  // test_event_code is only attached during an explicit server-side test session
  // or on a pixel explicitly marked `is_dedicated_test === true`.
  const effectiveTestCode = testSession
    ? testSession.testEventCode
    : px.is_dedicated_test && px.test_event_code?.trim()
      ? px.test_event_code.trim()
      : null;

  const isTestDispatch = Boolean(effectiveTestCode);

  const results = await dispatchUniversalWebEvent({
    configId: px.id,
    eventName: webEventName,
    eventId: event.eventId,
    sourceUrl: event.sanitizedSourceUrl.href,
    userAgent,
    clientIp,
    fbp: event.fbp,
    fbc: event.fbc,
    testEventCode: effectiveTestCode,
    destinations,
    hasAlreadyClaimed: px.user_id
      ? async (pixelId: string) => {
          const claimBase = {
            user_id: px.user_id,
            dashboard_id: px.dashboard_id ?? null,
            pixel_config_id: px.id,
            pixel_id: pixelId,
            event_name: webEventName,
            event_id: event.eventId,
            channel: "server",
            delivery_status: "received",
            is_test: isTestDispatch,
            source_domain: sourceDomain,
          };
          try {
            let { error } = await admin.from("pixel_event_logs").insert({
              ...claimBase,
              test_session_id: testSession?.id ?? null,
            });
            if (error && (error.code === "42703" || error.code === "PGRST204")) {
              const retry = await admin.from("pixel_event_logs").insert(claimBase);
              error = retry.error;
            }
            if (!error) return "claimed";
            if (error.code === "23505") return "duplicate";
            // Allow explicit pre-013 compatibility only when table doesn't exist yet.
            if (error.code === "42P01" || error.code === "PGRST205") return "claimed";
            // Fail-safe on unexpected persistence errors: do NOT dispatch without durable idempotency!
            console.warn("[rrbfy pixel] idempotency_claim_unavailable", error.code);
            return "unavailable";
          } catch {
            console.warn("[rrbfy pixel] idempotency_claim_exception");
            return "unavailable";
          }
        }
      : undefined,
  });

  if (px.user_id) {
    for (const r of results) {
      // Never overwrite an existing record on duplicate attempts or downgrade an accepted record!
      if (r.status === "duplicate") continue;
      const logStatus = mapDispatchToLogStatus(r.status);
      try {
        await admin
          .from("pixel_event_logs")
          .update({
            delivery_status: logStatus,
            http_status: r.httpStatus ?? null,
            events_received: r.eventsReceived ?? null,
            meta_error_code: r.metaErrorCode ?? null,
            meta_error_subcode: r.metaErrorSubcode ?? null,
            fbtrace_id: r.fbtraceId ?? null,
            diagnostic_note:
              r.status === "missing_credential"
                ? "Credencial CAPI ausente ou não validada para este Pixel ID."
                : isTestDispatch
                  ? "Enviado em sessão de teste autorizada."
                  : null,
          })
          .eq("pixel_config_id", px.id)
          .eq("pixel_id", r.pixelId)
          .eq("event_name", webEventName)
          .eq("event_id", event.eventId)
          .eq("channel", "server")
          .neq("delivery_status", "accepted");
      } catch {
        // Ignore when migration 013 table does not exist yet.
      }
    }

    // Update last activity timestamp (and validated status on real accepted event)
    const anyAccepted = results.some((r) => r.status === "accepted");
    if (anyAccepted) {
      try {
        const patch: Record<string, unknown> = {
          last_activity_at: new Date().toISOString(),
        };
        if (!isTestDispatch) {
          patch.connection_status = "validated";
          patch.last_validated_at = new Date().toISOString();
        }
        await admin.from("pixels_config").update(patch).eq("id", px.id);
      } catch {
        // Graceful on pre-013 schema.
      }
    }
  }

  const primary = results[0];
  return jsonReply(
    {
      ok: results.some((r) => r.status === "accepted" || r.status === "duplicate"),
      status: primary?.status ?? "unavailable",
      eventName: webEventName,
      eventId: event.eventId,
      httpStatus: primary?.httpStatus,
      eventsReceived: primary?.eventsReceived,
      metaCode: primary?.metaErrorCode,
      ...(testSession ? { sessionPixelId: testSession.pixelId } : {}),
      results: results.map((r) => ({
        pixelId: r.pixelId,
        status: r.status,
        httpStatus: r.httpStatus,
        eventsReceived: r.eventsReceived,
        metaCode: r.metaErrorCode,
      })),
    },
    200,
    authorizedOrigin,
  );
}

/**
 * GET /api/pixel.js?id=<CONFIG_UUID>
 * Serves the universal RRBFY tracking script for ANY active Meta pixel config.
 * Supports browser-only, server-only (full collector, never empty!), and both
 * (shared event_id + trackSingle deduplication). Never exposes CAPI access_token.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const configId = url.searchParams.get("id")?.trim() ?? "";

  if (!UUID_RE.test(configId)) {
    return diagnosticScript("invalid_or_missing_id");
  }
  if (!isAdminConfigured) {
    return diagnosticScript("server_not_configured");
  }

  const { data: px, reason } = await loadPixelConfig(configId);
  if (!px) {
    return diagnosticScript(reason);
  }
  if (px.status !== "active") {
    return diagnosticScript("inactive_pixel");
  }

  const pixelIds = parsePixelIds(px.pixel_id);
  if (pixelIds.length === 0) {
    return diagnosticScript("invalid_pixel_id");
  }

  const mode = isValidDeliveryMode(px.delivery_method) ? px.delivery_method : "both";
  const { domains: allowedDomains } = parseAllowedDomains(px.allowed_domains);
  const signingSecret = getTrackingSigningSecret();
  const hasAnyServerToken = resolvePixelDestinations(px).some((d) =>
    Boolean(d.accessToken),
  );
  const capiEnabled = Boolean(
    mode !== "browser" &&
      hasAnyServerToken &&
      allowedDomains.length > 0 &&
      signingSecret,
  );

  const installToken =
    capiEnabled && signingSecret
      ? signInstallToken({ configId: px.id, allowedDomains }, signingSecret)
      : null;

  const icTexts = String(px.ic_button_text ?? "QUERO APROVEITAR")
    .split(/[|\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const script = buildUniversalPixelScript({
    configId: px.id,
    pixelIds,
    mode,
    endpoint: `${url.origin}/api/pixel.js?id=${encodeURIComponent(px.id)}`,
    installToken,
    capiEnabled,
    allowedDomains,
    icEnabled: px.ic_enabled !== false,
    icRuleType: String(px.ic_rule_type ?? "contains_text"),
    icTexts,
    leadEnabled: Boolean(px.lead_enabled),
    leadRuleType: String(px.lead_rule_type ?? "form_submit"),
    leadRuleValue: String(px.lead_rule_value ?? ""),
    atcEnabled: Boolean(px.atc_enabled),
    atcRuleType: String(px.atc_rule_type ?? "css_selector"),
    atcRuleValue: String(px.atc_rule_value ?? ""),
  });

  return new NextResponse(script, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "private, no-cache, must-revalidate",
      Vary: "Origin, Referer",
    },
  });
}
