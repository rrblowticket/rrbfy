import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  discoverMetaAdAccounts,
  type DiscoveredMetaAdAccount,
  type DiscoveredMetaBusiness,
} from "@/lib/meta/ad-status";
import {
  buildMetaPortfolioOptions,
  PERSONAL_BM_ID,
  type MetaAccountOption,
  type MetaBusinessOption,
} from "@/lib/meta/portfolio-helpers";

export type DashboardMetaAccountRecord = MetaAccountOption & {
  accessToken: string | null;
  dashboardId: string | null;
};

export type OtherPlatformAccountRecord = {
  id: string;
  name: string;
  platform: string;
  account_id: string;
  status: string;
  last_sync_at: string | null;
  access_token: string | null;
};

export type DashboardMetaHierarchyResult = {
  businesses: MetaBusinessOption[];
  accounts: DashboardMetaAccountRecord[];
  selectedAccountId: string | null;
  selectedBusinessId: string | null;
  otherPlatformAccounts: OtherPlatformAccountRecord[];
  notMigrated: boolean;
};

type RawDbAccount = {
  id: string;
  name: string;
  platform: string;
  account_id: string;
  status: string;
  selected?: boolean | null;
  dashboard_id?: string | null;
  last_sync_at?: string | null;
  access_token?: string | null;
  profile_name?: string | null;
  business_id?: string | null;
  business_name?: string | null;
};

function isMissingColErr(
  err: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("column") && msg.includes("does not exist");
}

function cleanExtId(raw: string | null | undefined): string {
  return String(raw ?? "")
    .trim()
    .replace(/^act_/, "");
}

/**
 * Loads the full Business Portfolio (BM) -> Ad Account hierarchy for the active
 * dashboard using only its own stored credentials and read-only Meta discovery.
 */
export async function loadDashboardMetaHierarchy(
  supabase: SupabaseClient,
  activeDashboardId: string | null,
  _isDefaultDashboard: boolean,
  opts?: { forceRefresh?: boolean },
): Promise<DashboardMetaHierarchyResult> {
  const empty: DashboardMetaHierarchyResult = {
    businesses: [],
    accounts: [],
    selectedAccountId: null,
    selectedBusinessId: null,
    otherPlatformAccounts: [],
    notMigrated: false,
  };

  let userId: string | null = null;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  } catch {
    userId = null;
  }

  if (!userId || !activeDashboardId) return empty;

  let rows: RawDbAccount[] = [];

  const fullRes = await supabase
    .from("ad_accounts")
    .select(
      "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name,business_id,business_name",
    )
    .eq("user_id", userId)
    .eq("dashboard_id", activeDashboardId)
    .order("name", { ascending: true });

  if (fullRes.error) {
    if (fullRes.error.code === "42P01") {
      return { ...empty, notMigrated: true };
    }
    if (isMissingColErr(fullRes.error)) {
      const midRes = await supabase
        .from("ad_accounts")
        .select(
          "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name",
        )
        .eq("user_id", userId)
        .eq("dashboard_id", activeDashboardId)
        .order("name", { ascending: true });
      if (midRes.error) {
        return { ...empty, notMigrated: isMissingColErr(midRes.error) || midRes.error.code === "42P01" };
      } else {
        rows = (midRes.data ?? []) as RawDbAccount[];
      }
    } else {
      return empty;
    }
  } else {
    rows = (fullRes.data ?? []) as RawDbAccount[];
  }

  // Non-meta accounts scoped to active dashboard (preserving existing behavior)
  const scopedOtherRaw =
    rows.filter((a) => a.platform !== "meta" && a.dashboard_id === activeDashboardId);

  let enabledOther = scopedOtherRaw.filter((a) => a.status === "active");
  {
    const selectedOther = scopedOtherRaw.filter((a) => a.selected === true);
    if (selectedOther.length > 0 || scopedOtherRaw.length !== 1) {
      enabledOther = selectedOther;
    }
  }
  const otherPlatformAccounts: OtherPlatformAccountRecord[] = enabledOther.map(
    (a) => ({
      id: a.id,
      name: a.name,
      platform: a.platform,
      account_id: a.account_id,
      status: a.status,
      last_sync_at: a.last_sync_at ?? null,
      access_token: a.access_token ?? null,
    }),
  );

  // Only credentials explicitly stored in the current dashboard may be used.
  const allMetaRows = rows.filter((a) => a.platform === "meta" && a.dashboard_id === activeDashboardId);
  const tokenProfiles = new Map<string, string | null>();
  for (const r of allMetaRows) {
    const t = (r.access_token ?? "").trim();
    if (t && !tokenProfiles.has(t)) {
      tokenProfiles.set(t, r.profile_name ?? null);
    }
  }

  // Live cached read-only Meta discovery (5-min TTL unless forceRefresh is true)
  const discoveredByExtId = new Map<
    string,
    {
      account: DiscoveredMetaAdAccount;
      accessToken: string;
      profileName: string | null;
    }
  >();
  const extraBusinessesMap = new Map<string, DiscoveredMetaBusiness>();

  if (tokenProfiles.size > 0) {
    const discoveries = await Promise.all(
      Array.from(tokenProfiles.entries()).map(async ([token, savedProfile]) => {
        const res = await discoverMetaAdAccounts(token, {
          forceRefresh: opts?.forceRefresh,
          timeoutMs: 7000,
        }).catch(() => null);
        return { token, savedProfile, res };
      }),
    );

    for (const { token, savedProfile, res } of discoveries) {
      if (!res || !res.ok) continue;
      const profileName = res.profileName || savedProfile || null;
      for (const bm of res.businesses) {
        if (!extraBusinessesMap.has(bm.id)) {
          extraBusinessesMap.set(bm.id, bm);
        }
      }
      for (const acc of res.accounts) {
        const extId = cleanExtId(acc.accountId);
        if (!extId) continue;
        if (!discoveredByExtId.has(extId)) {
          discoveredByExtId.set(extId, {
            account: { ...acc, accountId: extId },
            accessToken: token,
            profileName,
          });
        }
      }
    }
  }

  // Build map of rows strictly scoped to this dashboard.
  const dashboardMetaByExtId = new Map<string, RawDbAccount>();

  for (const r of allMetaRows) {
    const extId = cleanExtId(r.account_id);
    if (!extId) continue;
    const belongsHere = r.dashboard_id === activeDashboardId;
    if (belongsHere) {
      const existing = dashboardMetaByExtId.get(extId);
      if (!existing || (r.selected && !existing.selected)) {
        dashboardMetaByExtId.set(extId, r);
      }
    }
  }

  // Reading integrations is side-effect free. New accounts are imported only by an explicit connection or refresh.
  const effectiveMetaRows = Array.from(dashboardMetaByExtId.values());

  const enrichedRecords: DashboardMetaAccountRecord[] = effectiveMetaRows.map(
    (r) => {
      const extId = cleanExtId(r.account_id);
      const disc = discoveredByExtId.get(extId)?.account;
      const personalLabel = r.profile_name
        ? `${r.profile_name} (Sua conta)`
        : "Sua conta (Pessoal)";
      const businessId =
        disc?.businessId || r.business_id || PERSONAL_BM_ID;
      const businessName =
        disc?.businessName ||
        r.business_name ||
        (businessId === PERSONAL_BM_ID ? personalLabel : `BM ${businessId}`);

      return {
        id: r.id,
        accountId: extId,
        name: r.name || `Conta ${extId}`,
        platform: "meta",
        status: r.status || "active",
        selected: Boolean(r.selected),
        businessId,
        businessName,
        lastSyncAt: r.last_sync_at ?? null,
        profileName: r.profile_name ?? null,
        accessToken: r.access_token ?? null,
        dashboardId: r.dashboard_id ?? null,
      };
    },
  );

  const { businesses, accounts } = buildMetaPortfolioOptions(
    enrichedRecords,
    Array.from(extraBusinessesMap.values()),
  );

  const selectedAccounts = accounts.filter((a) => a.selected);
  const selectedRecord =
    selectedAccounts[0] ?? null;

  return {
    businesses,
    accounts,
    selectedAccountId: selectedRecord?.id ?? null,
    selectedBusinessId: selectedRecord?.businessId ?? null,
    otherPlatformAccounts,
    notMigrated: false,
  };
}
