import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function PATCH(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const body = (await request.json()) as {
    level: "accounts" | "campaigns" | "adsets" | "ads";
    externalId: string;
    active: boolean;
  };

  const {activeDashboardId}=await resolveActiveDashboard(supabase);
  if (!activeDashboardId || !["accounts","campaigns","adsets","ads"].includes(body.level)) return NextResponse.json({ok:false,error:"Dashboard ou nível inválido."},{status:400});
  if (body.level === "accounts") {
    const { error } = await supabase
      .from("ad_accounts")
      .update({ status: body.active ? "active" : "paused" })
      .eq("id", body.externalId)
      .eq("user_id", user.id).eq("dashboard_id",activeDashboardId).eq("selected",true);

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const { data: accounts } = await supabase
    .from("ad_accounts")
    .select("id")
    .eq("user_id", user.id)
    .eq("platform", "meta").eq("dashboard_id",activeDashboardId).eq("selected",true);

  const accountIds = (accounts ?? []).map((a) => a.id);
  if (accountIds.length === 0) return NextResponse.json({ ok: true });

  const column =
    body.level === "campaigns"
      ? "campaign_id"
      : body.level === "adsets"
        ? "adset_id"
        : "ad_id";

  const { error } = await supabase
    .from("meta_metrics")
    .update({ status: body.active ? "ACTIVE" : "PAUSED" })
    .in("ad_account_id", accountIds)
    .eq(column, body.externalId);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
