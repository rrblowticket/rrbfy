import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

function isMissingColErr(
  err: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("column") && msg.includes("does not exist");
}

/**
 * Selects the tracked Meta ad account for the active dashboard (persisting in
 * Supabase with graceful fallback when migrations 005/007/010 aren't applied).
 * Strictly local DB update — zero write calls to Meta Graph API.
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

  const activeDashboardId = body.dashboard_id?.trim();
  if (!activeDashboardId) return NextResponse.json({ ok: false, error: "Informe o dashboard." }, { status: 400 });
  const { data: ownedDashboard } = await supabase.from("dashboards").select("id").eq("id", activeDashboardId).eq("user_id", user.id).maybeSingle();
  if (!ownedDashboard) return NextResponse.json({ ok: false, error: "Dashboard não encontrado." }, { status: 404 });

  type TargetRow = {
    id: string;
    account_id: string;
    name: string;
    platform: string;
    status: string;
    access_token: string | null;
    profile_name: string | null;
    dashboard_id: string | null;
    business_id?: string | null;
    business_name?: string | null;
  };

  let targetRes = await supabase
    .from("ad_accounts")
    .select(
      "id,account_id,name,platform,status,access_token,profile_name,dashboard_id,business_id,business_name",
    )
    .eq("id", requestedAccountId)
    .eq("user_id", user.id)
    .eq("platform", "meta")
    .eq("dashboard_id", activeDashboardId)
    .maybeSingle();

  if (isMissingColErr(targetRes.error)) {
    targetRes = await supabase
      .from("ad_accounts")
      .select(
        "id,account_id,name,platform,status,access_token,profile_name,dashboard_id",
      )
      .eq("id", requestedAccountId)
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .eq("dashboard_id", activeDashboardId)
      .maybeSingle();
  }

  const targetRow = targetRes.data as TargetRow | null;
  if (targetRes.error || !targetRow) {
    return NextResponse.json(
      { ok: false, error: "Conta Meta não encontrada para este usuário." },
      { status: 404 },
    );
  }

  const targetRowId = targetRow.id;
  const targetExternalId = targetRow.account_id;
  const targetName = targetRow.name;

  // Primary atomic selection via RPC (migration 007)
  const { data: rpcSelected, error: rpcError } = await supabase.rpc(
    "select_dashboard_meta_account",
    {
      p_dashboard_id: activeDashboardId,
      p_account_id: targetRowId,
    },
  );

  if (rpcError || !rpcSelected) {
    // Graceful fallback if migration 007 isn't applied or row spans dashboards (missing migration 005)
    await supabase
      .from("ad_accounts")
      .update({ selected: false })
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .eq("dashboard_id", activeDashboardId)
      .neq("id", targetRowId);

    const { error: selErr } = await supabase
      .from("ad_accounts")
      .update({ selected: true })
      .eq("id", targetRowId)
      .eq("user_id", user.id)
      .eq("dashboard_id", activeDashboardId);

    if (selErr) {
      return NextResponse.json(
        { ok: false, error: selErr.message },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    id: targetRowId,
    accountId: targetExternalId,
    name: targetName,
  });
}
