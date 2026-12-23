import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { discoverMetaAdAccounts } from "@/lib/meta/ad-status";

/**
 * 1-click Meta connection via access token:
 * Calls discoverMetaAdAccounts (/me, paginated /me/adaccounts, and /me/businesses)
 * and imports every ad account grouped by profile_name.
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

  const discovery = await discoverMetaAdAccounts(accessToken, { timeoutMs: 9000 });
  if (!discovery.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          discovery.error ?? "Token inválido ou sem permissão ads_read.",
      },
      { status: 400 },
    );
  }

  const list = discovery.accounts;
  if (list.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Nenhuma conta de anúncios encontrada neste token." },
      { status: 404 },
    );
  }

  const profileName = discovery.profileName ?? "Perfil Meta (Token)";
  let savedCount = 0;

  for (const acc of list) {
    const extId = acc.accountId;
    if (!extId) continue;
    const accName = acc.name;
    const accStatus = acc.status;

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
      const updWithBiz = await supabase
        .from("ad_accounts")
        .update({
          name: accName,
          access_token: accessToken,
          profile_name: profileName,
          status: accStatus,
          business_id: acc.businessId,
          business_name: acc.businessName,
        })
        .eq("id", existing.id);
      if (!updWithBiz.error) {
        savedCount += 1;
      } else {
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
      }
    } else {
      const insWithBiz = await supabase.from("ad_accounts").insert({
        user_id: user.id,
        platform: "meta",
        account_id: extId,
        name: accName,
        access_token: accessToken,
        profile_name: profileName,
        dashboard_id: dashboardId,
        selected: false,
        status: accStatus,
        business_id: acc.businessId,
        business_name: acc.businessName,
      });

      if (!insWithBiz.error) {
        savedCount += 1;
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
  }

  return NextResponse.json({
    ok: true,
    profileName,
    count: savedCount,
  });
}
