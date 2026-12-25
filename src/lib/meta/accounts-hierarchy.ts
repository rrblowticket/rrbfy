import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildMetaPortfolioOptions,
  PERSONAL_BM_ID,
  type MetaAccountOption,
  type MetaBusinessOption,
} from "@/lib/meta/portfolio-helpers";

export type DashboardMetaAccountRecord = MetaAccountOption & {
  accessToken: string | null;
  dashboardId: string | null;
  profileConnectionId: string | null;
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

/** Read persisted dashboard accounts only. Discovery is an explicit operation. */
export async function loadDashboardMetaHierarchy(
  supabase: SupabaseClient, activeDashboardId: string | null, _isDefaultDashboard: boolean,
  opts?: { forceRefresh?: boolean; syncNewAccounts?: boolean; includeAllProfiles?: boolean },
): Promise<DashboardMetaHierarchyResult> {
  const empty: DashboardMetaHierarchyResult = { businesses: [], accounts: [], selectedAccountId: null, selectedBusinessId: null, otherPlatformAccounts: [], notMigrated: false };
  if (!activeDashboardId) return empty;
  const {data:{user}} = await supabase.auth.getUser();
  if (!user) return empty;
  const {data,error} = await supabase.from("ad_accounts")
    .select("id,name,platform,account_id,status,selected,dashboard_id,last_sync_at,access_token,profile_name,business_id,business_name,profile_connection_id")
    .eq("user_id",user.id).eq("dashboard_id",activeDashboardId).order("name");
  if (error) return {...empty,notMigrated:true};
  const rows=data ?? [];
  const selected=rows.filter(r=>r.platform==="meta" && r.selected && r.profile_connection_id && r.access_token);
  const tracked=selected.length===1 ? selected[0] : null;
  const visible=rows.filter(r=>r.platform==="meta" && (opts?.includeAllProfiles || r.id===tracked?.id));
  const records: DashboardMetaAccountRecord[]=visible.map(r=>({
    id:r.id,accountId:String(r.account_id).replace(/^act_/,""),name:r.name,platform:r.platform,
    status:r.status,selected:Boolean(r.selected),businessId:r.business_id || PERSONAL_BM_ID,
    businessName:r.business_name || "Sua conta (Pessoal)",lastSyncAt:r.last_sync_at ?? null,
    profileName:r.profile_name ?? null,accessToken:r.access_token ?? null,dashboardId:r.dashboard_id,
    profileConnectionId:r.profile_connection_id ?? null,
  }));
  const {businesses,accounts}=buildMetaPortfolioOptions(records);
  const otherPlatformAccounts=rows.filter(r=>r.platform!=="meta" && r.selected && r.status==="active").map(r=>({
    id:r.id,name:r.name,platform:r.platform,account_id:r.account_id,status:r.status,last_sync_at:r.last_sync_at,access_token:r.access_token,
  }));
  return {businesses,accounts,selectedAccountId:tracked?.id ?? null,selectedBusinessId:tracked ? tracked.business_id || PERSONAL_BM_ID : null,otherPlatformAccounts,notMigrated:false};
}
