import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Diagnoses UTMs and tracking readiness for a selected Meta ad account.
 * Never fakes success: reports exact missing parameters or lack of data.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    ad_account_id?: string;
    dashboard_id?: string;
  };
  const accountId = body.ad_account_id;
  if (!accountId) {
    return NextResponse.json(
      { ok: false, error: "Selecione uma conta de anúncios para diagnosticar." },
      { status: 400 },
    );
  }

  const [{ data: metrics }, { data: orders }, { data: webhooks }] = await Promise.all([
    supabase
      .from("meta_metrics")
      .select("ad_id,ad_name,campaign_name,adset_name")
      .eq("ad_account_id", accountId)
      .limit(50),
    supabase
      .from("sales_orders")
      .select("utm_source,utm_campaign,utm_medium,utm_content")
      .eq("user_id", user.id)
      .limit(50),
    supabase
      .from("webhooks_config")
      .select("id,status")
      .eq("user_id", user.id)
      .eq("status", "active"),
  ]);

  const issues: string[] = [];
  const metricList = metrics ?? [];
  const orderList = orders ?? [];

  if (metricList.length === 0) {
    issues.push("Nenhum anúncio sincronizado ainda nesta conta (clique em Atualizar na aba Meta ou importe um CSV).");
  }

  if ((webhooks ?? []).length === 0) {
    issues.push("Nenhum webhook ativo cadastrado para receber vendas.");
  }

  const missingUtms = orderList.filter(
    (o) => !o.utm_source || !o.utm_campaign || !o.utm_medium || !o.utm_content,
  );

  if (orderList.length === 0) {
    issues.push("Nenhuma venda recebida ainda para validar o recebimento dos parâmetros utm_source, utm_campaign, utm_medium e utm_content.");
  } else if (missingUtms.length > 0) {
    issues.push(`${missingUtms.length} pedido(s) chegaram sem todos os parâmetros obrigatórios (utm_source, utm_campaign, utm_medium, utm_content).`);
  }

  const status: "approved" | "warning" | "incorrect" =
    issues.length === 0
      ? "approved"
      : metricList.length === 0 || missingUtms.length > 0
        ? "incorrect"
        : "warning";

  if (body.dashboard_id) {
    await supabase
      .from("dashboards")
      .update({ diagnostic_status: status })
      .eq("id", body.dashboard_id)
      .eq("user_id", user.id);
  }

  return NextResponse.json({
    ok: true,
    status,
    issues,
    checkedAds: metricList.length,
    checkedOrders: orderList.length,
  });
}
