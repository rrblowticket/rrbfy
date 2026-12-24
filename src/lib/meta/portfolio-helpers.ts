export const PERSONAL_BM_ID = "personal";

export type MetaBusinessSeed = {
  id: string;
  name: string;
  isPersonal: boolean;
};

export type MetaBusinessOption = {
  id: string;
  name: string;
  isPersonal: boolean;
  accountCount: number;
};

export type MetaAccountOption = {
  id: string;
  accountId: string;
  name: string;
  platform: string;
  status: string;
  selected: boolean;
  businessId: string;
  businessName: string;
  lastSyncAt: string | null;
  profileName: string | null;
};

/**
 * Groups Meta ad accounts by Business Portfolio (BM), sorting BMs alphabetically
 * with personal accounts ("Sua conta") last — matching Meta Ads Manager.
 */
export function buildMetaPortfolioOptions<T extends MetaAccountOption>(
  accounts: T[],
  extraBusinesses: MetaBusinessSeed[] = [],
): { businesses: MetaBusinessOption[]; accounts: T[] } {
  const sortedAccounts = [...accounts].sort((a, b) =>
    a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }),
  );

  const bmMap = new Map<string, MetaBusinessOption>();

  for (const bm of extraBusinesses) {
    if (!bm.id) continue;
    bmMap.set(bm.id, {
      id: bm.id,
      name: bm.name,
      isPersonal: bm.isPersonal,
      accountCount: 0,
    });
  }

  for (const acc of sortedAccounts) {
    const bmId = acc.businessId || PERSONAL_BM_ID;
    const isPersonal = bmId === PERSONAL_BM_ID;
    const existing = bmMap.get(bmId);
    if (existing) {
      existing.accountCount += 1;
      if (
        (!existing.name || existing.name === bmId) &&
        acc.businessName
      ) {
        existing.name = acc.businessName;
      }
    } else {
      bmMap.set(bmId, {
        id: bmId,
        name:
          acc.businessName ||
          (isPersonal
            ? acc.profileName
              ? `${acc.profileName} (Sua conta)`
              : "Sua conta (Pessoal)"
            : `BM ${bmId}`),
        isPersonal,
        accountCount: 1,
      });
    }
  }

  const businesses = Array.from(bmMap.values()).sort((a, b) => {
    if (a.isPersonal !== b.isPersonal) {
      return a.isPersonal ? 1 : -1;
    }
    return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  });

  return { businesses, accounts: sortedAccounts };
}

/**
 * Resolves which Meta ad accounts should be queried for metrics/insights given
 * the active BM filter, explicit ad account filter, and saved selection flag.
 */
export function resolveScopedMetaAccounts<
  T extends { id: string; businessId: string; selected: boolean },
>(allAccounts: T[], bmFilter: string, contaFilter: string): T[] {
  if (contaFilter && contaFilter !== "all") {
    return allAccounts.filter((a) => a.id === contaFilter);
  }
  if (bmFilter && bmFilter !== "all") {
    return allAccounts.filter((a) => a.businessId === bmFilter);
  }
  const selected = allAccounts.filter((a) => a.selected);
  if (selected.length > 0) return selected;
  if (allAccounts.length > 0) return [allAccounts[0]];
  return [];
}

/**
 * Strictly scopes rows to the active dashboard so newly created dashboards
 * never inherit accounts, profiles, or BMs from other dashboards or unassigned rows.
 */
export function filterRowsForDashboard<
  T extends { dashboard_id?: string | null },
>(
  rows: T[],
  activeDashboardId: string | null,
  isDefaultDashboard: boolean,
  hasDashboardCol = true,
): T[] {
  if (!hasDashboardCol || !activeDashboardId) return rows;
  return rows.filter(
    (r) =>
      r.dashboard_id === activeDashboardId ||
      (isDefaultDashboard && !r.dashboard_id),
  );
}
