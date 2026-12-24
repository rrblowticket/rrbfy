import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import {
  discoverMetaAdAccounts,
  type DiscoveredMetaAdAccount,
  type DiscoveredMetaBusiness,
} from "@/lib/meta/ad-status";
import { filterRowsForDashboard } from "@/lib/meta/portfolio-helpers";

type StoredTokenRow = {
  access_token: string | null;
  profile_name: string | null;
  dashboard_id?: string | null;
};

function isMissingColErr(
  err: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("column") && msg.includes("does not exist");
}

/**
 * Re-discovers Meta ad accounts (including Business Portfolio owned/client accounts)
 * STRICTLY using the tokens saved on the active dashboard (read-only GET requests).
 * Never borrows tokens or accounts from other dashboards.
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
  };
  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(
    supabase,
    body.dashboard_id?.trim() || null,
  );

  const { data: existingRows, error: fetchErr } = await supabase
    .from("ad_accounts")
    .select("access_token,profile_name,dashboard_id")
    .eq("user_id", user.id)
    .eq("platform", "meta");

  if (fetchErr) {
    return NextResponse.json(
      { ok: false, error: fetchErr.message },
      { status: 500 },
    );
  }

  const dashboardRows = filterRowsForDashboard(
    (existingRows ?? []) as StoredTokenRow[],
    activeDashboardId,
    isDefaultDashboard,
    true,
  );

  const tokenProfiles = new Map<string, string | null>();
  let hasRowWithoutToken = false;
  for (const row of dashboardRows) {
    const t = (row.access_token ?? "").trim();
    if (t) {
      if (!tokenProfiles.has(t)) {
        tokenProfiles.set(t, row.profile_name ?? null);
      }
    } else {
      hasRowWithoutToken = true;
    }
  }
  if (hasRowWithoutToken) {
    const envToken = (process.env.META_ACCESS_TOKEN ?? "").trim();
    if (envToken && !tokenProfiles.has(envToken)) {
      tokenProfiles.set(envToken, null);
    }
  }

  if (dashboardRows.length === 0 || tokenProfiles.size === 0) {
    const emptyMsg =
      "Nenhum perfil Meta conectado neste dashboard. Clique em “Adicionar perfil” para conectar.";
    return NextResponse.json({
      ok: false,
      discovered: 0,
      added: 0,
      updated: 0,
      businesses: [],
      accounts: [],
      warning: emptyMsg,
      error: emptyMsg,
    });
  }

  const discoveredByAccId = new Map<
    string,
    { account: DiscoveredMetaAdAccount; accessToken: string; profileName: string }
  >();
  const businessesMap = new Map<string, DiscoveredMetaBusiness>();
  const warnings: string[] = [];

  for (const [token, savedProfileName] of tokenProfiles.entries()) {
    const res = await discoverMetaAdAccounts(token, {
      timeoutMs: 9000,
      forceRefresh: true,
    });
    if (!res.ok) {
      if (res.error) warnings.push(res.error);
      continue;
    }
    const profileName =
      res.profileName || savedProfileName || "Perfil Meta Conectado";
    for (const bm of res.businesses) {
      businessesMap.set(bm.id, bm);
    }
    for (const acc of res.accounts) {
      if (!discoveredByAccId.has(acc.accountId)) {
        discoveredByAccId.set(acc.accountId, {
          account: acc,
          accessToken: token,
          profileName,
        });
      }
    }
  }

  const discoveredList = Array.from(discoveredByAccId.values());
  if (discoveredList.length === 0) {
    const msg =
      warnings[0] ??
      "Nenhuma conta de anúncios encontrada nos tokens deste dashboard. Verifique as permissões ou reconecte o perfil.";
    return NextResponse.json({
      ok: false,
      discovered: 0,
      added: 0,
      updated: 0,
      businesses: [],
      accounts: [],
      warning: msg,
      error: msg,
    });
  }

  let hasBizCols = true;
  let added = 0;
  let updated = 0;
  const savedAccounts: Array<{
    accountId: string;
    name: string;
    status: "active" | "paused";
    businessId: string | null;
    businessName: string | null;
    isNew: boolean;
  }> = [];

  for (const entry of discoveredList) {
    const { account: acc, accessToken, profileName } = entry;

    let existingQuery = supabase
      .from("ad_accounts")
      .select("id,selected")
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .eq("account_id", acc.accountId);

    if (activeDashboardId) {
      existingQuery = existingQuery.eq("dashboard_id", activeDashboardId);
    }

    const { data: existing } = await existingQuery.maybeSingle();

    if (existing) {
      const patch: Record<string, unknown> = {
        name: acc.name,
        status: acc.status,
        access_token: accessToken,
        profile_name: profileName,
      };
      if (hasBizCols) {
        patch.business_id = acc.businessId;
        patch.business_name = acc.businessName;
      }

      let updRes = await supabase
        .from("ad_accounts")
        .update(patch)
        .eq("id", existing.id)
        .eq("user_id", user.id);

      if (isMissingColErr(updRes.error) && hasBizCols) {
        hasBizCols = false;
        delete patch.business_id;
        delete patch.business_name;
        updRes = await supabase
          .from("ad_accounts")
          .update(patch)
          .eq("id", existing.id)
          .eq("user_id", user.id);
      }

      if (!updRes.error) {
        updated += 1;
        savedAccounts.push({
          accountId: acc.accountId,
          name: acc.name,
          status: acc.status,
          businessId: acc.businessId,
          businessName: acc.businessName,
          isNew: false,
        });
      } else {
        warnings.push(`${acc.name}: ${updRes.error.message}`);
      }
      continue;
    }

    const insPayload: Record<string, unknown> = {
      user_id: user.id,
      platform: "meta",
      account_id: acc.accountId,
      name: acc.name,
      access_token: accessToken,
      profile_name: profileName,
      dashboard_id: activeDashboardId,
      selected: false,
      status: acc.status,
    };
    if (hasBizCols) {
      insPayload.business_id = acc.businessId;
      insPayload.business_name = acc.businessName;
    }

    let insRes = await supabase.from("ad_accounts").insert(insPayload);
    if (isMissingColErr(insRes.error) && hasBizCols) {
      hasBizCols = false;
      delete insPayload.business_id;
      delete insPayload.business_name;
      insRes = await supabase.from("ad_accounts").insert(insPayload);
    }

    if (!insRes.error) {
      added += 1;
      savedAccounts.push({
        accountId: acc.accountId,
        name: acc.name,
        status: acc.status,
        businessId: acc.businessId,
        businessName: acc.businessName,
        isNew: true,
      });
    } else {
      warnings.push(`${acc.name}: ${insRes.error.message}`);
    }
  }

  const businesses = Array.from(businessesMap.values()).sort((a, b) => {
    if (a.isPersonal !== b.isPersonal) return a.isPersonal ? 1 : -1;
    return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  });

  return NextResponse.json({
    ok: true,
    discovered: discoveredList.length,
    added,
    updated,
    businesses,
    accounts: savedAccounts,
    warning: warnings.length > 0 ? warnings.join(" | ") : null,
  });
}
