import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  loadDashboardAdAccounts,
  resolveActiveDashboard,
} from "@/lib/data/active-dashboard";
import { repairHotmartOrdersForUser } from "@/lib/webhooks/normalize";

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
  inline_link_clicks?: string;
  cpm?: string;
  ctr?: string;
  cpc?: string;
  actions?: MetaAction[];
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

  // Always repair historical Hotmart orders so net commissions stay accurate
  await repairHotmartOrdersForUser(supabase, user.id);

  // 1. Buscar contas Meta ativas do dashboard selecionado
  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(
    supabase,
    bodyDashboardId,
  );
  const { accounts: dashboardAccounts, notMigrated } =
    await loadDashboardAdAccounts(supabase, activeDashboardId, isDefaultDashboard);

  if (notMigrated) {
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

  // Fallback: variáveis de ambiente META_ACCESS_TOKEN e META_AD_ACCOUNT_ID apenas se não houver contas Meta no dashboard
  const metaAccountsCount = dashboardAccounts.filter((a) => a.platform === "meta").length;
  if (accountsToSync.length === 0 && metaAccountsCount === 0) {
    const envToken = (process.env.META_ACCESS_TOKEN ?? "").trim();
    const envAccountIds = (process.env.META_AD_ACCOUNT_ID ?? "")
      .split(",")
      .map(normalizeAccountId)
      .filter(Boolean);

    if (!envToken || envAccountIds.length === 0) {
      return NextResponse.json({
        ok: true,
        syncedAccounts: 0,
        syncedRows: 0,
        syncedAt: new Date().toISOString(),
        message:
          "Nenhuma conta Meta Ads selecionada neste dashboard. Ative uma conta em Integrações.",
      });
    }

    for (const extId of envAccountIds) {
      const { data: existing } = await supabase
        .from("ad_accounts")
        .select("id,account_id,name")
        .eq("user_id", user.id)
        .eq("platform", "meta")
        .eq("account_id", extId)
        .maybeSingle();

      if (existing) {
        accountsToSync.push({
          id: existing.id,
          account_id: extId,
          name: existing.name,
          access_token: envToken,
        });
      }
    }
  }

  if (accountsToSync.length === 0) {
    return NextResponse.json({
      ok: true,
      syncedAccounts: 0,
      syncedRows: 0,
      syncedAt: new Date().toISOString(),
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
    "inline_link_clicks",
    "actions",
    "cpm",
    "ctr",
    "cpc",
  ].join(",");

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

      if (insights.length > 0) {
        const dates = Array.from(new Set(insights.map((r) => r.date_start)));
        await supabase
          .from("meta_metrics")
          .delete()
          .eq("ad_account_id", acc.id)
          .in("date", dates);

        const payload = insights.map((r) => ({
          ad_account_id: acc.id,
          date: r.date_start,
          hour: 0,
          campaign_id: r.campaign_id,
          campaign_name: r.campaign_name,
          adset_id: r.adset_id ?? null,
          adset_name: r.adset_name ?? null,
          ad_id: r.ad_id ?? null,
          ad_name: r.ad_name ?? null,
          status: "ACTIVE",
          budget: 0,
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
        }));

        const { error: insErr } = await supabase.from("meta_metrics").insert(payload);
        if (insErr) {
          errors.push(`${acc.name}: ${insErr.message}`);
          continue;
        }
        totalRows += payload.length;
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

  return NextResponse.json({
    ok: errors.length === 0,
    syncedAccounts: accountsToSync.length,
    syncedRows: totalRows,
    syncedAt: new Date().toISOString(),
    errors,
  });
}
