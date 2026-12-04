import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * 1-click Meta connection via access token:
 * Calls /me and /me/adaccounts and imports every ad account grouped by profile_name.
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
    access_token?: string;
    dashboard_id?: string | null;
  };

  const accessToken = (body.access_token ?? "").trim();
  const dashboardId = body.dashboard_id || null;

  if (!accessToken) {
    return NextResponse.json({ ok: false, error: "Cole o Token de Acesso da Meta." }, { status: 400 });
  }

  const [meRes, accountsRes] = await Promise.all([
    fetch(
      `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store" },
    ),
    fetch(
      `https://graph.facebook.com/v21.0/me/adaccounts?fields=id,account_id,name,account_status&limit=100&access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store" },
    ),
  ]);

  const meJson = (await meRes.json()) as {
    name?: string;
    error?: { message?: string };
  };
  const accJson = (await accountsRes.json()) as {
    data?: { id: string; account_id: string; name: string; account_status: number }[];
    error?: { message?: string };
  };

  if (!accountsRes.ok || accJson.error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          accJson.error?.message ??
          meJson.error?.message ??
          "Token inválido ou sem permissão ads_read.",
      },
      { status: 400 },
    );
  }

  const list = accJson.data ?? [];
  if (list.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Nenhuma conta de anúncios encontrada neste token." },
      { status: 404 },
    );
  }

  const profileName = meJson.name ?? "Perfil Meta (Token)";
  let savedCount = 0;

  for (const acc of list) {
    const extId = String(acc.account_id || acc.id || "").replace(/^act_/, "");
    if (!extId) continue;
    const accName = acc.name || `Conta ${extId}`;
    const accStatus = acc.account_status === 1 ? "active" : "paused";

    // Check if already exists for this dashboard
    let existingQuery = supabase
      .from("ad_accounts")
      .select("id")
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .eq("account_id", extId);

    if (dashboardId) {
      existingQuery = existingQuery.eq("dashboard_id", dashboardId);
    }

    const { data: existing } = await existingQuery.maybeSingle();

    if (existing) {
      const { error } = await supabase
        .from("ad_accounts")
        .update({
          name: accName,
          access_token: accessToken,
          profile_name: profileName,
          status: accStatus,
        })
        .eq("id", existing.id);
      if (!error) savedCount += 1;
    } else {
      const { error } = await supabase.from("ad_accounts").insert({
        user_id: user.id,
        platform: "meta",
        account_id: extId,
        name: accName,
        access_token: accessToken,
        profile_name: profileName,
        dashboard_id: dashboardId,
        selected: false,
        status: accStatus,
      });

      if (error) {
        // Fallback if migration 005 isn't applied yet and unique constraint is on (user_id, platform, account_id)
        const { error: upErr } = await supabase.from("ad_accounts").upsert(
          {
            user_id: user.id,
            platform: "meta",
            account_id: extId,
            name: accName,
            access_token: accessToken,
            profile_name: profileName,
            dashboard_id: dashboardId,
            status: accStatus,
          },
          { onConflict: "user_id,platform,account_id" },
        );
        if (!upErr) savedCount += 1;
      } else {
        savedCount += 1;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    profileName,
    count: savedCount,
  });
}
