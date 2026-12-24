import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { loadDashboardMetaHierarchy } from "@/lib/meta/accounts-hierarchy";

/**
 * Returns the full Business Portfolio (BM) -> Ad Account hierarchy for the
 * active dashboard. Never exposes raw access tokens to the client.
 */
export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const explicitDashboardId = url.searchParams.get("dashboardId")?.trim() || null;
  const forceRefresh = url.searchParams.get("refresh") === "1";

  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(
    supabase,
    explicitDashboardId,
  );
  const hierarchy = await loadDashboardMetaHierarchy(
    supabase,
    activeDashboardId,
    isDefaultDashboard,
    { forceRefresh, syncNewAccounts: forceRefresh },
  );

  if (hierarchy.notMigrated) {
    return NextResponse.json(
      { ok: false, error: "Tabela ad_accounts não encontrada." },
      { status: 500 },
    );
  }

  const safeAccounts = hierarchy.accounts.map((acc) => ({
    id: acc.id,
    accountId: acc.accountId,
    name: acc.name,
    platform: acc.platform,
    status: acc.status,
    selected: acc.selected,
    businessId: acc.businessId,
    businessName: acc.businessName,
    lastSyncAt: acc.lastSyncAt,
    profileName: acc.profileName,
  }));

  return NextResponse.json({
    ok: true,
    businesses: hierarchy.businesses,
    accounts: safeAccounts,
    selectedAccountId: hierarchy.selectedAccountId,
    selectedBusinessId: hierarchy.selectedBusinessId,
  });
}
