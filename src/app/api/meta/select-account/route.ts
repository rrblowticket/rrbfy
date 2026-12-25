import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";

function isMissingColErr(
  err: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("column") && msg.includes("does not exist");
}

/**
 * Selects the tracked Meta ad account for the active dashboard (strictly scoped
 * — never copies accounts across dashboards). Local DB update only.
 */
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
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    dashboard_id?: string | null;
    account_id?: string | null;
  };
  const requestedAccountId = String(body.account_id ?? "").trim();
  if (!requestedAccountId) {
    return NextResponse.json(
      { ok: false, error: "Informe a conta de anúncios desejada." },
      { status: 400 },
    );
  }

  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(
    supabase,
    body.dashboard_id?.trim() || null,
  );
  if (!activeDashboardId) {
    return NextResponse.json(
      { ok: false, error: "Dashboard ativo não encontrado." },
      { status: 404 },
    );
  }

  const {data:targetRow,error}=await supabase.from("ad_accounts").select("id,account_id,name,profile_connection_id")
    .eq("id",requestedAccountId).eq("user_id",user.id).eq("dashboard_id",activeDashboardId).eq("platform","meta").maybeSingle();
  if (error || !targetRow?.profile_connection_id) return NextResponse.json({ok:false,error:"Conta não vinculada a este perfil/dashboard."},{status:404});
  const {data:rpcSelected,error:rpcError}=await supabase.rpc("select_dashboard_meta_account",{p_dashboard_id:activeDashboardId,p_account_id:targetRow.id});
  if (rpcError || !rpcSelected) return NextResponse.json({ok:false,error:"Não foi possível salvar a seleção."},{status:409});
  return NextResponse.json({ok:true,id:targetRow.id,accountId:targetRow.account_id,name:targetRow.name});
}
