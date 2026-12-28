import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export const DASHBOARD_COOKIE = "rrbfy_dashboard";

export type ActiveDashboardInfo = {
  activeDashboardId: string | null;
  isDefaultDashboard: boolean;
};

export type DashboardAccountRow = {
  id: string;
  name: string;
  platform: string;
  account_id: string;
  status: string;
  currency?: string | null;
  last_sync_at: string | null;
  access_token: string | null;
};

function normalizeOptionalCurrency(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/**
 * Resolves the user's currently active dashboard from an explicit ID or the
 * `rrbfy_dashboard` cookie, falling back to the default or first dashboard.
 */
export async function resolveActiveDashboard(
  supabase: SupabaseClient,
  explicitDashboardId?: string | null,
): Promise<ActiveDashboardInfo> {
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  const cookieId = cookieStore.get(DASHBOARD_COOKIE)?.value?.trim() || null;
  const preferredId = explicitDashboardId?.trim() || cookieId;

  const { data: dashboards } = await supabase
    .from("dashboards")
    .select("id,is_default,created_at")
    .order("created_at", { ascending: true });

  const list = (dashboards ?? []) as { id: string; is_default: boolean }[];
  if (list.length === 0) {
    return { activeDashboardId: null, isDefaultDashboard: true };
  }

  const matched =
    (preferredId && list.find((d) => d.id === preferredId)) ||
    list.find((d) => d.is_default) ||
    list[0];

  return {
    activeDashboardId: matched.id,
    isDefaultDashboard: Boolean(matched.is_default) || list[0]?.id === matched.id,
  };
}

/**
 * Loads only the ad accounts belonging to the active dashboard AND selected/enabled
 * by the user (avoiding cross-dashboard leaks and unselected BM accounts).
 */
export async function loadDashboardAdAccounts(
  supabase: SupabaseClient,
  activeDashboardId: string | null,
  isDefaultDashboard: boolean,
): Promise<{ accounts: DashboardAccountRow[]; notMigrated: boolean }> {
  type RawAcc = {
    id: string;
    name: string;
    platform: string;
    account_id: string;
    status: string;
    currency?: string | null;
    selected?: boolean | null;
    dashboard_id?: string | null;
    last_sync_at?: string | null;
    access_token?: string | null;
  };

  let rows: RawAcc[] = [];
  let hasExtraCols = true;

  const fullWithCurrencyRes = await supabase
    .from("ad_accounts")
    .select(
      "id,name,platform,account_id,status,currency,selected,dashboard_id,last_sync_at,access_token",
    )
    .order("name", { ascending: true });

  if (!fullWithCurrencyRes.error) {
    rows = (fullWithCurrencyRes.data ?? []) as RawAcc[];
  } else {
    const fullRes = await supabase
      .from("ad_accounts")
      .select(
        "id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token",
      )
      .order("name", { ascending: true });

    if (fullRes.error) {
      hasExtraCols = false;
      const baseRes = await supabase
        .from("ad_accounts")
        .select("id,name,platform,account_id,status,last_sync_at,access_token")
        .order("name", { ascending: true });
      if (baseRes.error) {
        return { accounts: [], notMigrated: baseRes.error.code === "42P01" };
      }
      rows = (baseRes.data ?? []) as RawAcc[];
    } else {
      rows = (fullRes.data ?? []) as RawAcc[];
    }
  }

  let scoped = rows;
  if (hasExtraCols && activeDashboardId) {
    scoped = rows.filter(
      (a) =>
        a.dashboard_id === activeDashboardId ||
        (isDefaultDashboard && !a.dashboard_id && a.platform !== "meta"),
    );
  }

  const otherAccounts = scoped.filter((a) => a.platform !== "meta");
  let enabled = otherAccounts.filter((a) => a.status === "active");
  if (hasExtraCols) {
    const selected = otherAccounts.filter((a) => a.selected === true);
    if (selected.length > 0 || otherAccounts.length !== 1) enabled = selected;
  }

  const selectedMeta = hasExtraCols && activeDashboardId
    ? scoped.filter((a) => a.platform === "meta" && a.selected === true)
    : [];
  if (selectedMeta.length === 1) enabled.push(selectedMeta[0]);

  return {
    accounts: enabled.map((a) => ({
      id: a.id,
      name: a.name,
      platform: a.platform,
      account_id: a.account_id,
      status: a.status,
      currency: normalizeOptionalCurrency(a.currency),
      last_sync_at: a.last_sync_at ?? null,
      access_token: a.access_token ?? null,
    })),
    notMigrated: false,
  };
}
