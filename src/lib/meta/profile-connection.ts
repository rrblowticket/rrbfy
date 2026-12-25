import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { discoverMetaAdAccounts } from "@/lib/meta/ad-status";

export const hashOAuthState = (state: string) => createHash("sha256").update(state).digest("hex");
export const newOAuthState = () => randomBytes(32).toString("base64url");

export async function saveVerifiedMetaConnection(userId: string, dashboardId: string, token: string, expiresAt: string | null = null, connectionId: string | null = null) {
  const admin = createAdminClient();
  const { data: dashboard, error: ownerError } = await admin.from("dashboards").select("id").eq("id", dashboardId).eq("user_id", userId).maybeSingle();
  if (ownerError || !dashboard) throw new Error("Dashboard indisponível.");
  const result = await discoverMetaAdAccounts(token, { timeoutMs: 9000, forceRefresh: true });
  if (!result.ok || !result.profileId || result.accounts.length === 0) throw new Error("Não foi possível confirmar o perfil e suas contas na Meta. Verifique as permissões.");
  const { data, error } = await admin.rpc("save_verified_meta_connection", {
    p_user: userId, p_dashboard: dashboardId, p_profile: result.profileId, p_name: result.profileName || "Perfil Meta",
    p_token: token, p_expires: expiresAt, p_connection: connectionId,
    p_accounts: result.accounts.map(a => ({ account_id: a.accountId, name: a.name, status: a.status, business_id: a.businessId, business_name: a.businessName })),
  });
  if (error) throw new Error("Não foi possível salvar este perfil com segurança. Reconecte o perfil correto.");
  return { count: Number(data), profileName: result.profileName, discovered: result.accounts.length };
}
