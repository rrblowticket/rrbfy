import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  discoverMetaAdAccounts,
  type DiscoveredMetaAdAccount,
} from "@/lib/meta/ad-status";
import {
  buildMetaPortfolioOptions,
  filterRowsForDashboard,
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
 * Loads the Business Portfolio (BM) -> Ad Account hierarchy STRICTLY scoped to
 * the active dashboard. Never borrows tokens, profiles, BMs, or accounts from
 * other dashboards. Newly created dashboards always start empty (0 accounts).
 */
export async function loadDashboardMetaHierarchy(
  supabase: SupabaseClient,
  activeDashboardId: string | null,
  isDefaultDashboard: boolean,
  opts?: { forceRefresh?: boolean; syncNewAccounts?: boolean },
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

  let hasBizCols = true;
  let hasExtraCols = true;
  let rows: RawDbAccount[] = [];

  const fullRes = await supabase
    .from("ad_accounts")
    .select(
      "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name,business_id,business_name",
    )
    .order("name", { ascending: true });

  if (fullRes.error) {
    if (fullRes.error.code === "42P01") {
      return { ...empty, notMigrated: true };
    }
    if (isMissingColErr(fullRes.error)) {
      hasBizCols = false;
      const midRes = await supabase
        .from("ad_accounts")
        .select(
          "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name",
        )
        .order("name", { ascending: true });
      if (midRes.error) {
        hasExtraCols = false;
        const baseRes = await supabase
          .from("ad_accounts")
          .select("id,name,platform,account_id,status,last_sync_at,access_token")
          .order("name", { ascending: true });
        if (baseRes.error) {
          return { ...empty, notMigrated: baseRes.error.code === "42P01" };
        }
        rows = (baseRes.data ?? []) as RawDbAccount[];
      } else {
        rows = (midRes.data ?? []) as RawDbAccount[];
      }
    } else {
      return empty;
    }
  } else {
    rows = (fullRes.data ?? []) as RawDbAccount[];
  }

  // Non-meta accounts scoped to active dashboard
  const scopedOtherRaw = filterRowsForDashboard(
    rows.filter((a) => a.platform !== "meta"),
    activeDashboardId,
    isDefaultDashboard,
    hasExtraCols,
  );

  let enabledOther = scopedOtherRaw.filter((a) => a.status === "active");
  if (hasExtraCols) {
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

  // STRICT isolation: filter Meta rows strictly to the active dashboard BEFORE any token lookup
  const dashboardMetaRows = filterRowsForDashboard(
    rows.filter((a) => a.platform === "meta"),
    activeDashboardId,
    isDefaultDashboard,
    hasExtraCols,
  );

  // Short-circuit immediately when this dashboard has NO Meta accounts connected yet.
  // Never borrow tokens from other dashboards, never read META_ACCESS_TOKEN, never call Meta API.
  if (dashboardMetaRows.length === 0) {
    return {
      businesses: [],
      accounts: [],
      selectedAccountId: null,
      selectedBusinessId: null,
      otherPlatformAccounts,
      notMigrated: false,
    };
  }

  // Collect unique Meta access tokens ONLY from this dashboard's own rows
  const tokenProfiles = new Map<string, string | null>();
  let hasRowWithoutToken = false;
  for (const r of dashboardMetaRows) {
    const t = (r.access_token ?? "").trim();
    if (t) {
      if (!tokenProfiles.has(t)) {
        tokenProfiles.set(t, r.profile_name ?? null);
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

  // Live cached read-only Meta discovery (5-min TTL unless forceRefresh is true)
  const discoveredByExtId = new Map<
    string,
    {
      account: DiscoveredMetaAdAccount;
      accessToken: string;
      profileName: string | null;
    }
  >();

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

  const dashboardMetaByExtId = new Map<string, RawDbAccount>();
  for (const r of dashboardMetaRows) {
    const extId = cleanExtId(r.account_id);
    if (!extId) continue;
    const existing = dashboardMetaByExtId.get(extId);
    if (!existing || (r.selected && !existing.selected)) {
      dashboardMetaByExtId.set(extId, r);
    }
  }

  const effectiveMetaRows: RawDbAccount[] = [];
  const handledExtIds = new Set<string>();
  const allowInsertNew = Boolean(opts?.syncNewAccounts);

  // Enrich existing dashboard rows with live BM metadata (never insert deleted accounts on normal loads)
  if (userId && discoveredByExtId.size > 0) {
    const existingUpdateTasks = Array.from(dashboardMetaByExtId.entries()).map(
      async ([extId, existingInDash]) => {
        const discovered = discoveredByExtId.get(extId);
        if (!discovered) {
          return { extId, row: existingInDash };
        }
        const { account: acc, accessToken, profileName } = discovered;

        const needsNameStatus =
          existingInDash.name !== acc.name ||
          existingInDash.status !== acc.status;
        const needsBiz =
          hasBizCols &&
          ((acc.businessId && existingInDash.business_id !== acc.businessId) ||
            (acc.businessName &&
              existingInDash.business_name !== acc.businessName));

        if (needsNameStatus || needsBiz) {
          const patch: Record<string, unknown> = {
            name: acc.name,
            status: acc.status,
          };
          if (hasBizCols) {
            patch.business_id = acc.businessId;
            patch.business_name = acc.businessName;
          }
          if (profileName && !existingInDash.profile_name && hasExtraCols) {
            patch.profile_name = profileName;
          }
          const updRes = await supabase
            .from("ad_accounts")
            .update(patch)
            .eq("id", existingInDash.id)
            .eq("user_id", userId);
          if (isMissingColErr(updRes.error) && hasBizCols) {
            hasBizCols = false;
            await supabase
              .from("ad_accounts")
              .update({ name: acc.name, status: acc.status })
              .eq("id", existingInDash.id)
              .eq("user_id", userId);
          }
        }

        return {
          extId,
          row: {
            ...existingInDash,
            name: acc.name,
            status: acc.status,
            profile_name: existingInDash.profile_name ?? profileName,
            business_id: acc.businessId ?? existingInDash.business_id ?? null,
            business_name:
              acc.businessName ?? existingInDash.business_name ?? null,
            access_token: existingInDash.access_token || accessToken,
          } satisfies RawDbAccount,
        };
      },
    );

    const updatedItems = await Promise.all(existingUpdateTasks);
    for (const item of updatedItems) {
      handledExtIds.add(item.extId);
      effectiveMetaRows.push(item.row);
    }

    // Only insert newly discovered accounts for THIS dashboard's token on explicit refresh
    if (allowInsertNew) {
      const insertTasks = Array.from(discoveredByExtId.entries())
        .filter(([extId]) => !dashboardMetaByExtId.has(extId))
        .map(async ([extId, discovered]) => {
          const { account: acc, accessToken, profileName } = discovered;
          const insertPayload: Record<string, unknown> = {
            user_id: userId,
            platform: "meta",
            account_id: extId,
            name: acc.name,
            access_token: accessToken,
            status: acc.status,
          };
          if (hasExtraCols) {
            insertPayload.dashboard_id = activeDashboardId;
            insertPayload.profile_name = profileName;
            insertPayload.selected = false;
          }
          if (hasBizCols) {
            insertPayload.business_id = acc.businessId;
            insertPayload.business_name = acc.businessName;
          }

          let insRes = await supabase
            .from("ad_accounts")
            .insert(insertPayload)
            .select(
              hasBizCols
                ? "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name,business_id,business_name"
                : hasExtraCols
                  ? "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name"
                  : "id,name,platform,account_id,status,last_sync_at,access_token",
            )
            .single();

          if (isMissingColErr(insRes.error) && hasBizCols) {
            hasBizCols = false;
            delete insertPayload.business_id;
            delete insertPayload.business_name;
            insRes = await supabase
              .from("ad_accounts")
              .insert(insertPayload)
              .select(
                hasExtraCols
                  ? "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name"
                  : "id,name,platform,account_id,status,last_sync_at,access_token",
              )
              .single();
          }

          if (!insRes.error && insRes.data) {
            const inserted = insRes.data as unknown as RawDbAccount;
            return {
              extId,
              row: {
                ...inserted,
                business_id: acc.businessId ?? inserted.business_id ?? null,
                business_name:
                  acc.businessName ?? inserted.business_name ?? null,
                access_token: inserted.access_token || accessToken,
              } satisfies RawDbAccount,
            };
          }
          return null;
        });

      const insertedItems = await Promise.all(insertTasks);
      for (const item of insertedItems) {
        if (!item) continue;
        handledExtIds.add(item.extId);
        effectiveMetaRows.push(item.row);
      }
    }
  }

  // Include any DB-only Meta rows belonging to this dashboard that weren't processed above
  for (const [extId, row] of dashboardMetaByExtId.entries()) {
    if (!handledExtIds.has(extId)) {
      handledExtIds.add(extId);
      effectiveMetaRows.push(row);
    }
  }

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

  // Only pass enrichedRecords so BMs with 0 accounts in this dashboard never clutter dropdowns
  const { businesses, accounts } = buildMetaPortfolioOptions(enrichedRecords);

  const selectedAccounts = accounts.filter((a) => a.selected);
  const selectedRecord =
    selectedAccounts.length === 1
      ? selectedAccounts[0]
      : selectedAccounts[0] ?? accounts[0] ?? null;

  return {
    businesses,
    accounts,
    selectedAccountId: selectedRecord?.id ?? null,
    selectedBusinessId: selectedRecord?.businessId ?? null,
    otherPlatformAccounts,
    notMigrated: false,
  };
}
