import "server-only";
import { cookies } from "next/headers";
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
  last_sync_at: string | null;
  access_token: string | null;
};

/**
 * Resolves the user's currently active dashboard from an explicit ID or the
 * `rrbfy_dashboard` cookie, falling back to the default or first dashboard.
 */
export async function resolveActiveDashboard(
  supabase: SupabaseClient,
  explicitDashboardId?: string | null,
): Promise<ActiveDashboardInfo> {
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

  if (explicitDashboardId?.trim() && !list.some(d=>d.id===explicitDashboardId.trim())) return {activeDashboardId:null,isDefaultDashboard:false};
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
  if (!activeDashboardId) return {accounts:[],notMigrated:false};
  const {data:{user}}=await supabase.auth.getUser();
  if (!user) return {accounts:[],notMigrated:false};
  const {data,error}=await supabase.from("ad_accounts")
    .select("id,name,platform,account_id,status,last_sync_at,access_token,profile_connection_id")
    .eq("user_id",user.id).eq("dashboard_id",activeDashboardId).eq("selected",true);
  if (error) return {accounts:[],notMigrated:true};
  const rows=data ?? [];
  const meta=rows.filter(r=>r.platform==="meta" && r.profile_connection_id && r.access_token);
  return {accounts:rows.filter(r=>r.platform!=="meta" ? r.status==="active" : meta.length===1 && meta[0].id===r.id).map(r=>({
    id:r.id,name:r.name,platform:r.platform,account_id:r.account_id,status:r.status,last_sync_at:r.last_sync_at,access_token:r.access_token,
  })),notMigrated:false};
}
