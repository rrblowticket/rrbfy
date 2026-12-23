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
 * dashboard using cached read-only Meta Graph API discovery + DB rows, and
 * auto-syncs newly discovered accounts (e.g. IAB2) into `ad_accounts`.
 */
export async function loadDashboardMetaHierarchy(
  supabase: SupabaseClient,
  activeDashboardId: string | null,
  isDefaultDashboard: boolean,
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

  // Non-meta accounts scoped to active dashboard (preserving existing behavior)
  const scopedOtherRaw =
    hasExtraCols && activeDashboardId
      ? rows.filter(
          (a) =>
            a.platform !== "meta" &&
            (a.dashboard_id === activeDashboardId ||
              (isDefaultDashboard && !a.dashboard_id)),
        )
      : rows.filter((a) => a.platform !== "meta");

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

  // Collect unique Meta access tokens across ALL user Meta accounts + env token
  const allMetaRows = rows.filter((a) => a.platform === "meta");
  const tokenProfiles = new Map<string, string | null>();
  for (const r of allMetaRows) {
    const t = (r.access_token ?? "").trim();
    if (t && !tokenProfiles.has(t)) {
      tokenProfiles.set(t, r.profile_name ?? null);
    }
  }
  const envToken = (process.env.META_ACCESS_TOKEN ?? "").trim();
  if (envToken && !tokenProfiles.has(envToken)) {
    tokenProfiles.set(envToken, null);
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

  // Build map of DB Meta rows scoped to this dashboard + fallback rows across user
  const dashboardMetaByExtId = new Map<string, RawDbAccount>();
  const anyUserMetaByExtId = new Map<string, RawDbAccount>();

  for (const r of allMetaRows) {
    const extId = cleanExtId(r.account_id);
    if (!extId) continue;
    if (!anyUserMetaByExtId.has(extId)) {
      anyUserMetaByExtId.set(extId, r);
    }
    const belongsHere =
      !hasExtraCols ||
      !activeDashboardId ||
      r.dashboard_id === activeDashboardId ||
      (isDefaultDashboard && !r.dashboard_id);
    if (belongsHere) {
      const existing = dashboardMetaByExtId.get(extId);
      if (!existing || (r.selected && !existing.selected)) {
        dashboardMetaByExtId.set(extId, r);
      }
    }
  }

  // Auto-sync newly discovered accounts into ad_accounts for activeDashboardId (best-effort)
  const effectiveMetaRows: RawDbAccount[] = [];
  const handledExtIds = new Set<string>();

  if (userId && discoveredByExtId.size > 0) {
    const syncTasks = Array.from(discoveredByExtId.entries()).map(
      async ([extId, discovered]) => {
        const { account: acc, accessToken, profileName } = discovered;
        const existingInDash = dashboardMetaByExtId.get(extId);

        if (existingInDash) {
          // Update metadata if changed while preserving `selected`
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
              .eq("id", existingInDash.id);
            if (isMissingColErr(updRes.error) && hasBizCols) {
              hasBizCols = false;
              await supabase
                .from("ad_accounts")
                .update({ name: acc.name, status: acc.status })
                .eq("id", existingInDash.id);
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
        }

        // Not present in this dashboard yet — attempt insert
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
              business_name: acc.businessName ?? inserted.business_name ?? null,
              access_token: inserted.access_token || accessToken,
            } satisfies RawDbAccount,
          };
        }

        // Fallback if migration 005 isn't applied and row already exists on another dashboard
        const fallbackRow = anyUserMetaByExtId.get(extId);
        if (fallbackRow) {
          return {
            extId,
            row: {
              ...fallbackRow,
              name: acc.name,
              status: acc.status,
              selected:
                fallbackRow.dashboard_id === activeDashboardId
                  ? Boolean(fallbackRow.selected)
                  : false,
              profile_name: fallbackRow.profile_name ?? profileName,
              business_id: acc.businessId ?? fallbackRow.business_id ?? null,
              business_name:
                acc.businessName ?? fallbackRow.business_name ?? null,
              access_token: fallbackRow.access_token || accessToken,
            } satisfies RawDbAccount,
          };
        }

        return null;
      },
    );

    const synced = await Promise.all(syncTasks);
    for (const item of synced) {
      if (!item) continue;
      handledExtIds.add(item.extId);
      effectiveMetaRows.push(item.row);
    }
  }

  // Include any DB-only Meta rows belonging to this dashboard that weren't returned by live discovery
  for (const [extId, row] of dashboardMetaByExtId.entries()) {
    if (!handledExtIds.has(extId)) {
      handledExtIds.add(extId);
      effectiveMetaRows.push(row);
    }
  }

  // If dashboard still has 0 Meta accounts but user has Meta rows elsewhere (e.g. migration 005 pending), expose them
  if (effectiveMetaRows.length === 0 && anyUserMetaByExtId.size > 0) {
    for (const [extId, row] of anyUserMetaByExtId.entries()) {
      if (!handledExtIds.has(extId)) {
        handledExtIds.add(extId);
        effectiveMetaRows.push({
          ...row,
          selected:
            row.dashboard_id === activeDashboardId
              ? Boolean(row.selected)
              : false,
        });
      }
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

  const { businesses, accounts } = buildMetaPortfolioOptions(
    enrichedRecords,
    Array.from(extraBusinessesMap.values()),
  );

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
