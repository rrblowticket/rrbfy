import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  loadDashboardAdAccounts,
  resolveActiveDashboard,
} from "@/lib/data/active-dashboard";
import { repairHotmartOrdersForUser } from "@/lib/webhooks/normalize";
import { syncHotmartSalesForUser } from "@/lib/webhooks/hotmart-sync";

const GRAPH_VERSION = "v21.0";
const SAO_PAULO_TZ = "America/Sao_Paulo";

type MetaAction = {
  action_type: string;
  value: string;
};

type MetaInsightRow = {
  date_start: string;
  campaign_id: string;
  campaign_name: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  inline_link_clicks?: string;
  outbound_clicks?: MetaAction[] | string | number;
  cpm?: string;
  ctr?: string;
  cpc?: string;
  actions?: MetaAction[];
  action_values?: MetaAction[];
  video_play_actions?: MetaAction[];
  video_thruplay_watched_actions?: MetaAction[];
  video_avg_time_watched_actions?: MetaAction[];
  video_p25_watched_actions?: MetaAction[];
  video_p50_watched_actions?: MetaAction[];
  video_p75_watched_actions?: MetaAction[];
  video_p95_watched_actions?: MetaAction[];
  video_p100_watched_actions?: MetaAction[];
};

type MetaAdEnrichment = {
  effective_status: string | null;
  paused_at: string | null;
  budget: number;
  budget_type: "CBO" | "ABO" | null;
  creative_format: "video" | "image" | "carousel" | null;
  thumbnail_url: string | null;
};

type MetaAdApiNode = {
  id: string;
  effective_status?: string;
  status?: string;
  updated_time?: string;
  adset?: {
    id?: string;
    daily_budget?: string;
    lifetime_budget?: string;
  };
  campaign?: {
    id?: string;
    daily_budget?: string;
    lifetime_budget?: string;
  };
  creative?: {
    id?: string;
    thumbnail_url?: string;
    image_url?: string;
    video_id?: string;
    object_story_spec?: {
      video_data?: {
        video_id?: string;
        image_url?: string;
      };
      link_data?: {
        picture?: string;
        child_attachments?: unknown[];
      };
      photo_data?: {
        url?: string;
      };
    };
  };
};

function formatDateInTZ(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function extractAction(actions: MetaAction[] | undefined, types: string[]): number {
  if (!actions) return 0;
  for (const t of types) {
    const found = actions.find((a) => a.action_type === t);
    if (found) return Math.round(Number(found.value) || 0);
  }
  return 0;
}

function extractActionDecimal(actions: MetaAction[] | undefined, types: string[]): number {
  if (!actions) return 0;
  for (const t of types) {
    const found = actions.find((a) => a.action_type === t);
    if (found) {
      const n = Number(found.value);
      return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
    }
  }
  return 0;
}

function extractNullableInt(raw: MetaAction[] | string | number | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number" || typeof raw === "string") {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const preferred =
    raw.find((item) => item.action_type === "video_view" || item.action_type === "outbound_click") ??
    raw[0];
  const n = Number(preferred?.value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function extractNullableDecimal(raw: MetaAction[] | undefined): number | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const preferred = raw.find((item) => item.action_type === "video_view") ?? raw[0];
  const n = Number(preferred?.value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function extractActionNullableInt(actions: MetaAction[] | undefined, type: string): number | null {
  if (!actions) return null;
  const found = actions.find((a) => a.action_type === type);
  if (!found) return null;
  const n = Number(found.value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = err.message ?? "";
  return /column .* does not exist/i.test(msg) || /schema cache/i.test(msg);
}

async function fetchAdsMetadata(
  accountId: string,
  accessToken: string,
): Promise<Map<string, MetaAdEnrichment>> {
  const map = new Map<string, MetaAdEnrichment>();
  try {
    const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/act_${accountId}/ads`);
    url.searchParams.set(
      "fields",
      "id,effective_status,status,updated_time,adset{id,daily_budget,lifetime_budget},campaign{id,daily_budget,lifetime_budget},creative{id,thumbnail_url,image_url,video_id,object_story_spec}",
    );
    url.searchParams.set("limit", "500");
    url.searchParams.set("access_token", accessToken);

    let nextUrl: string | null = url.toString();
    let pages = 0;

    while (nextUrl && pages < 5) {
      pages += 1;
      const res = await fetch(nextUrl, { cache: "no-store" });
      if (!res.ok) break;
      const json = (await res.json()) as {
        data?: MetaAdApiNode[];
        paging?: { next?: string };
        error?: { message?: string };
      };
      if (json.error || !json.data) break;

      for (const ad of json.data) {
        if (!ad.id) continue;
        const effectiveStatus = ad.effective_status ?? ad.status ?? null;
        const campBudgetCents = Number(
          ad.campaign?.daily_budget ?? ad.campaign?.lifetime_budget ?? 0,
        );
        const adsetBudgetCents = Number(
          ad.adset?.daily_budget ?? ad.adset?.lifetime_budget ?? 0,
        );
        let budgetType: "CBO" | "ABO" | null = null;
        let budget = 0;
        if (Number.isFinite(campBudgetCents) && campBudgetCents > 0) {
          budgetType = "CBO";
          budget = Math.round(campBudgetCents) / 100;
        } else if (Number.isFinite(adsetBudgetCents) && adsetBudgetCents > 0) {
          budgetType = "ABO";
          budget = Math.round(adsetBudgetCents) / 100;
        }

        const spec = ad.creative?.object_story_spec;
        let creativeFormat: "video" | "image" | "carousel" | null = null;
        if (ad.creative?.video_id || spec?.video_data) {
          creativeFormat = "video";
        } else if (spec?.link_data?.child_attachments && spec.link_data.child_attachments.length > 0) {
          creativeFormat = "carousel";
        } else if (
          ad.creative?.thumbnail_url ||
          ad.creative?.image_url ||
          spec?.link_data ||
          spec?.photo_data
        ) {
          creativeFormat = "image";
        }

        const thumbnailUrl =
          ad.creative?.thumbnail_url ??
          ad.creative?.image_url ??
          spec?.video_data?.image_url ??
          spec?.link_data?.picture ??
          spec?.photo_data?.url ??
          null;

        map.set(ad.id, {
          effective_status: effectiveStatus,
          paused_at: effectiveStatus === "PAUSED" ? (ad.updated_time ?? null) : null,
          budget,
          budget_type: budgetType,
          creative_format: creativeFormat,
          thumbnail_url: thumbnailUrl,
        });
      }

      nextUrl = json.paging?.next ?? null;
    }
  } catch {
    /* Optional enrichment: insights sync must still succeed if ads metadata fails */
  }
  return map;
}

function normalizeAccountId(raw: string): string {
  return raw.trim().replace(/^act_/, "");
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json(
      { ok: false, error: "Supabase não configurado." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const today = formatDateInTZ(new Date());
  const defaultSince = addDays(today, -29);

  let since = defaultSince;
  let until = today;
  let bodyDashboardId: string | null = null;

  try {
    const body = (await request.json()) as {
      since?: string;
      until?: string;
      dashboardId?: string | null;
    };
    if (body?.since && /^\d{4}-\d{2}-\d{2}$/.test(body.since)) since = body.since;
    if (body?.until && /^\d{4}-\d{2}-\d{2}$/.test(body.until)) until = body.until;
    if (body?.dashboardId) bodyDashboardId = String(body.dashboardId);
  } catch {
    /* optional body */
  }

  // Run Hotmart official API sync and commission repair alongside Meta Ads sync
  const hotmartPromise = syncHotmartSalesForUser(supabase, user.id, {
    since,
    until,
    force: true,
  }).catch((e) => ({
    connected: false,
    synced: 0,
    validatedTests: 0,
    error: e instanceof Error ? e.message : "Erro ao sincronizar Hotmart.",
  }));
  const repairPromise = repairHotmartOrdersForUser(supabase, user.id);

  // 1. Buscar contas Meta ativas do dashboard selecionado
  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(
    supabase,
    bodyDashboardId,
  );
  const { accounts: dashboardAccounts, notMigrated } =
    await loadDashboardAdAccounts(supabase, activeDashboardId, isDefaultDashboard);

  if (notMigrated) {
    await Promise.all([hotmartPromise, repairPromise]);
    return NextResponse.json(
      { ok: false, error: "Tabela ad_accounts não encontrada." },
      { status: 500 },
    );
  }

  const accountsToSync: {
    id: string;
    account_id: string;
    name: string;
    access_token: string;
  }[] = [];

  for (const acc of dashboardAccounts) {
    if (acc.platform !== "meta") continue;
    const token = (acc.access_token || process.env.META_ACCESS_TOKEN || "").trim();
    if (token) {
      accountsToSync.push({
        id: acc.id,
        account_id: normalizeAccountId(acc.account_id),
        name: acc.name,
        access_token: token,
      });
    }
  }

  if (accountsToSync.length === 0) {
    const [hotmartRes] = await Promise.all([hotmartPromise, repairPromise]);
    return NextResponse.json({
      ok: true,
      syncedAccounts: 0,
      syncedRows: 0,
      syncedAt: new Date().toISOString(),
      hotmartConnected: hotmartRes.connected,
      hotmartSynced: hotmartRes.synced,
      hotmartError: hotmartRes.error,
      message: "Nenhuma conta Meta Ads selecionada neste dashboard.",
    });
  }

  const fields = [
    "campaign_id",
    "campaign_name",
    "adset_id",
    "adset_name",
    "ad_id",
    "ad_name",
    "spend",
    "impressions",
    "reach",
    "clicks",
    "inline_link_clicks",
    "outbound_clicks",
    "actions",
    "action_values",
    "video_play_actions",
    "video_thruplay_watched_actions",
    "video_avg_time_watched_actions",
    "video_p25_watched_actions",
    "video_p50_watched_actions",
    "video_p75_watched_actions",
    "video_p95_watched_actions",
    "video_p100_watched_actions",
    "cpm",
    "ctr",
    "cpc",
  ].join(",");

  const purchaseActionTypes = [
    "offsite_conversion.fb_pixel_purchase",
    "purchase",
    "omni_purchase",
  ];

  let totalRows = 0;
  const errors: string[] = [];

  for (const acc of accountsToSync) {
    const firstUrl = new URL(
      `https://graph.facebook.com/${GRAPH_VERSION}/act_${acc.account_id}/insights`,
    );
    firstUrl.searchParams.set("level", "ad");
    firstUrl.searchParams.set("time_increment", "1");
    firstUrl.searchParams.set("time_range", JSON.stringify({ since, until }));
    firstUrl.searchParams.set("limit", "500");
    firstUrl.searchParams.set("fields", fields);
    firstUrl.searchParams.set("access_token", acc.access_token);

    try {
      const adsMetaPromise = fetchAdsMetadata(acc.account_id, acc.access_token);
      const insights: MetaInsightRow[] = [];
      let nextUrl: string | null = firstUrl.toString();
      let pageCount = 0;

      while (nextUrl && pageCount < 10) {
        pageCount += 1;
        const res = await fetch(nextUrl, { cache: "no-store" });
        const json = (await res.json()) as {
          data?: MetaInsightRow[];
          paging?: { next?: string };
          error?: { message?: string };
        };

        if (!res.ok || json.error) {
          throw new Error(json.error?.message ?? res.statusText);
        }

        if (json.data?.length) {
          insights.push(...json.data);
        }
        nextUrl = json.paging?.next ?? null;
      }

      const adsMeta = await adsMetaPromise;

      if (insights.length > 0) {
        const dates = Array.from(new Set(insights.map((r) => r.date_start)));
        await supabase
          .from("meta_metrics")
          .delete()
          .eq("ad_account_id", acc.id)
          .in("date", dates);

        const basePayload: Record<string, unknown>[] = [];
        const fullPayload: Record<string, unknown>[] = [];

        for (const r of insights) {
          const meta = r.ad_id ? adsMeta.get(r.ad_id) : undefined;
          const videoPlays = extractNullableInt(r.video_play_actions);
          const thruplays = extractNullableInt(r.video_thruplay_watched_actions);
          const videoAvgTimeSec = extractNullableDecimal(r.video_avg_time_watched_actions);
          const videoP25 = extractNullableInt(r.video_p25_watched_actions);
          const videoP50 = extractNullableInt(r.video_p50_watched_actions);
          const videoP75 = extractNullableInt(r.video_p75_watched_actions);
          const videoP95 = extractNullableInt(r.video_p95_watched_actions);
          const videoP100 = extractNullableInt(r.video_p100_watched_actions);
          const rawVideo3s = extractActionNullableInt(r.actions, "video_view");
          const hasVideoSignals =
            videoPlays !== null ||
            thruplays !== null ||
            videoP25 !== null ||
            meta?.creative_format === "video";
          const video3sViews = rawVideo3s ?? (hasVideoSignals ? 0 : null);

          const baseRow: Record<string, unknown> = {
            ad_account_id: acc.id,
            date: r.date_start,
            hour: 0,
            campaign_id: r.campaign_id,
            campaign_name: r.campaign_name,
            adset_id: r.adset_id ?? null,
            adset_name: r.adset_name ?? null,
            ad_id: r.ad_id ?? null,
            ad_name: r.ad_name ?? null,
            status: meta?.effective_status ?? "ACTIVE",
            budget: meta?.budget ?? 0,
            spend: Number(r.spend ?? 0),
            impressions: Number(r.impressions ?? 0),
            reach: Number(r.reach ?? 0),
            link_clicks:
              Number(r.inline_link_clicks ?? 0) ||
              extractAction(r.actions, ["link_click"]),
            landing_page_views: extractAction(r.actions, [
              "landing_page_view",
              "omni_landing_page_view",
            ]),
            cpm: Number(r.cpm ?? 0),
            ctr: Number(r.ctr ?? 0),
            cpc: Number(r.cpc ?? 0),
            add_to_cart: extractAction(r.actions, ["add_to_cart", "omni_add_to_cart"]),
            initiate_checkout: extractAction(r.actions, [
              "initiate_checkout",
              "omni_initiated_checkout",
              "offsite_conversion.fb_pixel_initiate_checkout",
            ]),
          };

          basePayload.push(baseRow);
          fullPayload.push({
            ...baseRow,
            total_clicks: Number(r.clicks ?? 0),
            outbound_clicks: extractNullableInt(r.outbound_clicks),
            video_plays: videoPlays,
            video_3s_views: video3sViews,
            thruplays,
            video_avg_time_sec: videoAvgTimeSec,
            video_p25: videoP25,
            video_p50: videoP50,
            video_p75: videoP75,
            video_p95: videoP95,
            video_p100: videoP100,
            meta_purchases: extractAction(r.actions, purchaseActionTypes),
            meta_purchase_value: extractActionDecimal(r.action_values, purchaseActionTypes),
            effective_status: meta?.effective_status ?? null,
            paused_at: meta?.paused_at ?? null,
            budget_type: meta?.budget_type ?? null,
            creative_format: meta?.creative_format ?? (hasVideoSignals ? "video" : null),
            thumbnail_url: meta?.thumbnail_url ?? null,
            video_duration_sec: null,
          });
        }

        let { error: insErr } = await supabase.from("meta_metrics").insert(fullPayload);
        if (isMissingColumnError(insErr)) {
          const retry = await supabase.from("meta_metrics").insert(basePayload);
          insErr = retry.error;
        }
        if (insErr) {
          errors.push(`${acc.name}: ${insErr.message}`);
          continue;
        }
        totalRows += basePayload.length;
      }

      await supabase
        .from("ad_accounts")
        .update({ last_sync_at: new Date().toISOString() })
        .eq("id", acc.id);
    } catch (e) {
      errors.push(
        `${acc.name}: ${e instanceof Error ? e.message : "Erro de rede"}`,
      );
    }
  }

  const [hotmartRes] = await Promise.all([hotmartPromise, repairPromise]);

  return NextResponse.json({
    ok: errors.length === 0,
    syncedAccounts: accountsToSync.length,
    syncedRows: totalRows,
    syncedAt: new Date().toISOString(),
    hotmartConnected: hotmartRes.connected,
    hotmartSynced: hotmartRes.synced,
    hotmartError: hotmartRes.error,
    errors,
  });
}
