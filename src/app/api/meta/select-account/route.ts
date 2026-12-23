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

  const { activeDashboardId } = await resolveActiveDashboard(
    supabase,
    body.dashboard_id?.trim() || null,
  );
  if (!activeDashboardId) {
    return NextResponse.json(
      { ok: false, error: "Dashboard ativo não encontrado." },
      { status: 404 },
    );
  }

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
      .maybeSingle();
  }

  const targetRow = targetRes.data as TargetRow | null;
  if (targetRes.error || !targetRow) {
    return NextResponse.json(
      { ok: false, error: "Conta Meta não encontrada para este usuário." },
      { status: 404 },
    );
  }

  let targetRowId = targetRow.id;
  const targetExternalId = targetRow.account_id;
  const targetName = targetRow.name;

  // Ensure a row scoped to activeDashboardId exists when user picks an account from another/null dashboard
  if (targetRow.dashboard_id !== activeDashboardId) {
    const existingInDash = await supabase
      .from("ad_accounts")
      .select("id")
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .eq("account_id", targetRow.account_id)
      .eq("dashboard_id", activeDashboardId)
      .maybeSingle();

    if (existingInDash.data?.id) {
      targetRowId = String(existingInDash.data.id);
    } else {
      const insertPayload: Record<string, unknown> = {
        user_id: user.id,
        platform: "meta",
        account_id: targetRow.account_id,
        name: targetRow.name,
        access_token: targetRow.access_token,
        profile_name: targetRow.profile_name,
        dashboard_id: activeDashboardId,
        selected: false,
        status: targetRow.status,
      };
      if (targetRow.business_id !== undefined) {
        insertPayload.business_id = targetRow.business_id;
      }
      if (targetRow.business_name !== undefined) {
        insertPayload.business_name = targetRow.business_name;
      }

      let copyRes = await supabase
        .from("ad_accounts")
        .insert(insertPayload)
        .select("id")
        .single();

      if (isMissingColErr(copyRes.error)) {
        delete insertPayload.business_id;
        delete insertPayload.business_name;
        copyRes = await supabase
          .from("ad_accounts")
          .insert(insertPayload)
          .select("id")
          .single();
      }

      if (!copyRes.error && copyRes.data?.id) {
        targetRowId = String(copyRes.data.id);
      } else if (!targetRow.dashboard_id) {
        // If migration 005 blocks duplicate account_id, bind the unassigned row to activeDashboardId
        await supabase
          .from("ad_accounts")
          .update({ dashboard_id: activeDashboardId })
          .eq("id", targetRow.id)
          .eq("user_id", user.id);
      }
    }
  }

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
      .eq("user_id", user.id);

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
