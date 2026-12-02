import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const GRAPH_VERSION = "v21.0";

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

  let datePreset = "last_7d";
  try {
    const body = (await request.json()) as { datePreset?: string };
    if (body?.datePreset) datePreset = body.datePreset;
  } catch {
    /* optional body */
  }

  // 1. Buscar contas Meta ativas cadastradas no Supabase
  const { data: dbAccounts, error: accErr } = await supabase
    .from("ad_accounts")
    .select("id,account_id,name,access_token,status")
    .eq("user_id", user.id)
    .eq("platform", "meta")
    .eq("status", "active");

  if (accErr) {
    return NextResponse.json(
      { ok: false, error: `Erro ao buscar contas: ${accErr.message}` },
      { status: 500 },
    );
  }

  const accountsToSync: {
    id: string;
    account_id: string;
    name: string;
    access_token: string;
  }[] = [];

  for (const acc of dbAccounts ?? []) {
    const token = acc.access_token || process.env.META_ACCESS_TOKEN || "";
    if (token) {
      accountsToSync.push({
        id: acc.id,
        account_id: normalizeAccountId(acc.account_id),
        name: acc.name,
        access_token: token,
      });
    }
  }

  // Fallback: variáveis de ambiente META_ACCESS_TOKEN e META_AD_ACCOUNT_ID
  if (accountsToSync.length === 0) {
    const envToken = process.env.META_ACCESS_TOKEN ?? "";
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
          "Nenhuma conta Meta Ads ativa encontrada. Cadastre em ad_accounts ou defina META_ACCESS_TOKEN e META_AD_ACCOUNT_ID.",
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
      } else {
        const { data: created, error: createErr } = await supabase
          .from("ad_accounts")
          .insert({
            user_id: user.id,
            platform: "meta",
            account_id: extId,
            name: `Meta Ads (${extId})`,
            access_token: envToken,
            status: "active",
          })
          .select("id,account_id,name")
          .single();

        if (!createErr && created) {
          accountsToSync.push({
            id: created.id,
            account_id: extId,
            name: created.name,
            access_token: envToken,
          });
        }
      }
    }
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
    const url = new URL(
      `https://graph.facebook.com/${GRAPH_VERSION}/act_${acc.account_id}/insights`,
    );
    url.searchParams.set("level", "ad");
    url.searchParams.set("time_increment", "1");
    url.searchParams.set("date_preset", datePreset);
    url.searchParams.set("limit", "500");
    url.searchParams.set("fields", fields);
    url.searchParams.set("access_token", acc.access_token);

    try {
      const res = await fetch(url.toString(), { cache: "no-store" });
      const json = (await res.json()) as {
        data?: MetaInsightRow[];
        error?: { message?: string };
      };

      if (!res.ok || json.error) {
        errors.push(`${acc.name}: ${json.error?.message ?? res.statusText}`);
        continue;
      }

      const insights = json.data ?? [];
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
          link_clicks: Number(r.inline_link_clicks ?? 0),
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
