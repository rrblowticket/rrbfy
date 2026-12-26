import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { parseAllowedDomains } from "@/lib/tracking/domains";
import { loadPixelSecrets } from "@/lib/tracking/pixel-secrets";
import { computePixelConnectionStatus } from "@/lib/tracking/pixel-validation";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

type EventLogRow = {
  id: string;
  pixel_config_id: string;
  pixel_id: string;
  event_name: string;
  event_id: string;
  channel: "browser" | "server";
  delivery_status: string;
  is_test: boolean;
  test_session_id?: string | null;
  source_domain: string | null;
  http_status: number | null;
  events_received: number | null;
  meta_error_code: number | null;
  meta_error_subcode: number | null;
  fbtrace_id: string | null;
  diagnostic_note: string | null;
  created_at: string;
};

/**
 * GET /api/integrations/pixel-events?pixelConfigId=<uuid>&dashboardId=<uuid>[&onlyTest=1][&sessionId=<uuid>]
 * Returns sanitized per-pixel diagnostics, verification funnel stages, and recent
 * browser/server event logs including deduplication verification status scoped by
 * `(pixel_config_id, pixel_id, event_name, event_id)`.
 * Never returns tokens, emails, IPs or full raw payloads.
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: false, error: "Supabase não configurado." }, 503);
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const url = new URL(request.url);
  const pixelConfigId = url.searchParams.get("pixelConfigId")?.trim() ?? "";
  const dashboardId = url.searchParams.get("dashboardId")?.trim() ?? "";
  const onlyTest = url.searchParams.get("onlyTest") === "1";
  const sessionId = url.searchParams.get("sessionId")?.trim() ?? "";

  if (!UUID_RE.test(pixelConfigId) || !UUID_RE.test(dashboardId)) {
    return reply({ ok: false, error: "Informe dashboardId e pixelConfigId válidos." }, 400);
  }
  if (sessionId && !UUID_RE.test(sessionId)) {
    return reply({ ok: false, error: "ID de sessão inválido." }, 400);
  }

  // Strict user + dashboard ownership verification
  const { data: dash } = await supabase
    .from("dashboards")
    .select("id,name")
    .eq("id", dashboardId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!dash) return reply({ ok: false, error: "Dashboard não encontrado." }, 404);

  const fullPx = await supabase
    .from("pixels_config")
    .select(
      "id,name,pixel_id,status,delivery_method,allowed_domains,validated_pixel_ids,connection_status,last_validated_at,last_activity_at,atc_enabled,atc_rule_type,atc_rule_value,lead_enabled,ic_enabled,test_event_code,is_dedicated_test",
    )
    .eq("id", pixelConfigId)
    .eq("dashboard_id", dashboardId)
    .eq("user_id", user.id)
    .eq("platform", "meta")
    .maybeSingle();

  let pixelRow = fullPx.data as Record<string, unknown> | null;
  let migrationPending = false;
  if (fullPx.error && (fullPx.error.code === "42703" || fullPx.error.code === "PGRST204")) {
    migrationPending = true;
    const legacyPx = await supabase
      .from("pixels_config")
      .select(
        "id,name,pixel_id,status,delivery_method,atc_enabled,lead_enabled,ic_enabled,test_event_code",
      )
      .eq("id", pixelConfigId)
      .eq("dashboard_id", dashboardId)
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .maybeSingle();
    pixelRow = (legacyPx.data as Record<string, unknown> | null) ?? null;
  } else if (fullPx.error) {
    return reply({ ok: false, error: "Falha ao consultar o Pixel." }, 500);
  }

  if (!pixelRow) {
    return reply({ ok: false, error: "Pixel não encontrado neste dashboard." }, 404);
  }

  let events: EventLogRow[] = [];
  let logsAvailable = true;
  let logQuery = supabase
    .from("pixel_event_logs")
    .select(
      "id,pixel_config_id,pixel_id,event_name,event_id,channel,delivery_status,is_test,test_session_id,source_domain,http_status,events_received,meta_error_code,meta_error_subcode,fbtrace_id,diagnostic_note,created_at",
    )
    .eq("user_id", user.id)
    .eq("pixel_config_id", pixelConfigId)
    .order("created_at", { ascending: false })
    .limit(60);
  if (onlyTest) logQuery = logQuery.eq("is_test", true);
  if (sessionId) logQuery = logQuery.eq("test_session_id", sessionId);

  let logsRes = await logQuery;
  if (
    logsRes.error &&
    (logsRes.error.code === "42703" || logsRes.error.code === "PGRST204")
  ) {
    // Pre-014 fallback without test_session_id column
    migrationPending = true;
    let legacyLogQuery = supabase
      .from("pixel_event_logs")
      .select(
        "id,pixel_config_id,pixel_id,event_name,event_id,channel,delivery_status,is_test,source_domain,http_status,events_received,meta_error_code,meta_error_subcode,fbtrace_id,diagnostic_note,created_at",
      )
      .eq("user_id", user.id)
      .eq("pixel_config_id", pixelConfigId)
      .order("created_at", { ascending: false })
      .limit(60);
    if (onlyTest) legacyLogQuery = legacyLogQuery.eq("is_test", true);
    logsRes = (await legacyLogQuery) as typeof logsRes;
  }

  if (logsRes.error) {
    if (logsRes.error.code === "42P01" || logsRes.error.code === "PGRST205") {
      logsAvailable = false;
      migrationPending = true;
    } else {
      return reply({ ok: false, error: "Falha ao consultar o histórico de eventos." }, 500);
    }
  } else {
    events = (logsRes.data ?? []) as EventLogRow[];
  }

  // Pair browser + server records strictly by (pixel_config_id, pixel_id, event_name, event_id)
  const channelsByPair = new Map<string, Set<string>>();
  for (const ev of events) {
    const k = `${ev.pixel_config_id}::${ev.pixel_id}::${ev.event_name}::${ev.event_id}`;
    const set = channelsByPair.get(k) ?? new Set<string>();
    set.add(ev.channel);
    channelsByPair.set(k, set);
  }

  const enrichedEvents = events.map((ev) => {
    const channels = channelsByPair.get(
      `${ev.pixel_config_id}::${ev.pixel_id}::${ev.event_name}::${ev.event_id}`,
    );
    return {
      ...ev,
      deduplicationPaired: Boolean(
        channels && channels.has("browser") && channels.has("server"),
      ),
      possibleDuplicate: ev.delivery_status === "duplicate",
    };
  });

  const acceptedCount = events.filter((e) => e.delivery_status === "accepted").length;
  const rejectedCount = events.filter((e) => e.delivery_status === "rejected").length;
  const duplicateCount = events.filter((e) => e.delivery_status === "duplicate").length;
  const scriptLoaded = events.some((e) => e.event_name === "ScriptLoaded");
  const eventCaptured = events.some(
    (e) =>
      e.event_name !== "ScriptLoaded" &&
      e.event_name !== "RRBFYDiagnostic" &&
      (e.delivery_status === "captured" || e.delivery_status === "received" || e.delivery_status === "accepted"),
  );
  const deliveredToRrbfy = events.some((e) => e.channel === "server");
  const acceptedByMeta = events.some(
    (e) =>
      e.delivery_status === "accepted" &&
      (e.events_received ?? 0) >= 1 &&
      e.event_name !== "RRBFYDiagnostic",
  );
  const dedupVerified = enrichedEvents.some(
    (e) => e.deduplicationPaired && e.delivery_status === "accepted",
  );

  const secretRecord = await loadPixelSecrets(pixelConfigId, user.id);
  const hasToken = Boolean(
    secretRecord.sharedAccessToken || secretRecord.pixelCredentials.length > 0,
  );
  const { domains: allowedDomains } = parseAllowedDomains(pixelRow.allowed_domains);
  const persistedStatus = String(pixelRow.connection_status ?? "");
  const computedStatus = computePixelConnectionStatus({
    status: String(pixelRow.status ?? "active"),
    deliveryMethod: String(pixelRow.delivery_method ?? "both"),
    hasToken,
    allowedDomains,
    atcEnabled: Boolean(pixelRow.atc_enabled),
    atcRuleType: (pixelRow.atc_rule_type as string | null) ?? null,
    atcRuleValue: (pixelRow.atc_rule_value as string | null) ?? null,
    tokenCheck:
      persistedStatus === "invalid_token"
        ? "auth_rejected"
        : hasToken
          ? "ok"
          : "not_checked",
    scriptDetected: scriptLoaded,
    hasValidatedEvent: acceptedByMeta && !onlyTest,
  });

  return reply({
    ok: true,
    migrationPending,
    logsAvailable,
    sessionId: sessionId || null,
    pixel: {
      id: String(pixelRow.id),
      name: String(pixelRow.name),
      pixel_id: String(pixelRow.pixel_id),
      dashboard_name: String(dash.name),
      status: String(pixelRow.status),
      delivery_method: String(pixelRow.delivery_method ?? "both"),
      allowed_domains: allowedDomains,
      has_access_token: hasToken,
      has_legacy_test_code: Boolean(pixelRow.test_event_code),
      is_dedicated_test: Boolean(pixelRow.is_dedicated_test),
      connection_status: computedStatus,
      last_validated_at: (pixelRow.last_validated_at as string | null) ?? null,
      last_activity_at:
        (pixelRow.last_activity_at as string | null) ?? events[0]?.created_at ?? null,
    },
    stages: {
      scriptLoaded,
      eventCaptured,
      deliveredToRrbfy,
      acceptedByMeta,
      deduplicationVerified: dedupVerified,
    },
    counts: {
      total: events.length,
      accepted: acceptedCount,
      rejected: rejectedCount,
      duplicates: duplicateCount,
      dedupPairs: enrichedEvents.filter((e) => e.deduplicationPaired && e.channel === "server").length,
    },
    events: enrichedEvents,
  });
}
