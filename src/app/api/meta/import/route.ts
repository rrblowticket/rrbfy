import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export type ImportedMetaRow = {
  date: string;
  campaign_name: string;
  adset_name: string;
  ad_name: string;
  status: string;
  budget: number;
  spend: number;
  impressions: number;
  reach: number;
  cpm: number;
  link_clicks: number;
  ctr: number;
  cpc: number;
  landing_page_views: number;
};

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

  let body: { rows?: ImportedMetaRow[]; accountName?: string } = {};
  try {
    body = (await request.json()) as {
      rows?: ImportedMetaRow[];
      accountName?: string;
    };
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido." }, { status: 400 });
  }

  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Nenhuma linha válida encontrada no CSV." },
      { status: 400 },
    );
  }

  // Reuse first active Meta account or create a CSV account
  let { data: account } = await supabase
    .from("ad_accounts")
    .select("id")
    .eq("user_id", user.id)
    .eq("platform", "meta")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!account) {
    const { data: created, error: accErr } = await supabase
      .from("ad_accounts")
      .insert({
        user_id: user.id,
        platform: "meta",
        account_id: "csv_import",
        name: body.accountName?.trim() || "Meta Ads (Importação CSV)",
        status: "active",
      })
      .select("id")
      .single();

    if (accErr || !created) {
      return NextResponse.json(
        { ok: false, error: accErr?.message ?? "Erro ao criar conta." },
        { status: 500 },
      );
    }
    account = created;
  }

  const payload = rows.map((r, idx) => {
    const adName = r.ad_name || `Anúncio ${idx + 1}`;
    const adsetName = r.adset_name || adName;
    const campaignName = r.campaign_name || adsetName;
    return {
      ad_account_id: account.id,
      date: r.date,
      hour: 0,
      campaign_id: `csv_${campaignName.toLowerCase().replace(/\s+/g, "_").slice(0, 48)}`,
      campaign_name: campaignName,
      adset_id: `csv_${adsetName.toLowerCase().replace(/\s+/g, "_").slice(0, 48)}`,
      adset_name: adsetName,
      ad_id: `csv_${adName.toLowerCase().replace(/\s+/g, "_").slice(0, 48)}`,
      ad_name: adName,
      status: r.status.toUpperCase().includes("PAUS") || r.status.toLowerCase().includes("inativ")
        ? "PAUSED"
        : "ACTIVE",
      budget: Number(r.budget || 0),
      spend: Number(r.spend || 0),
      impressions: Math.round(Number(r.impressions || 0)),
      reach: Math.round(Number(r.reach || 0)),
      link_clicks: Math.round(Number(r.link_clicks || 0)),
      landing_page_views: Math.round(Number(r.landing_page_views || 0)),
      cpm: Number(r.cpm || 0),
      ctr: Number(r.ctr || 0),
      cpc: Number(r.cpc || 0),
      add_to_cart: 0,
      initiate_checkout: 0,
      ic_measured: false,
      meta_purchases: null,
    };
  });

  let { error: insErr } = await supabase.from("meta_metrics").insert(payload);
  if (
    insErr &&
    (insErr.code === "42703" ||
      insErr.code === "PGRST204" ||
      /ic_measured|meta_purchases/i.test(insErr.message ?? ""))
  ) {
    const fallbackPayload = payload.map((row) => {
      const copy: Record<string, unknown> = { ...row };
      delete copy.ic_measured;
      delete copy.meta_purchases;
      return copy;
    });
    const retry = await supabase.from("meta_metrics").insert(fallbackPayload);
    insErr = retry.error;
  }
  if (insErr) {
    return NextResponse.json(
      { ok: false, error: insErr.message },
      { status: 500 },
    );
  }

  await supabase
    .from("ad_accounts")
    .update({ last_sync_at: new Date().toISOString() })
    .eq("id", account.id);

  return NextResponse.json({
    ok: true,
    imported: payload.length,
    syncedAt: new Date().toISOString(),
  });
}
