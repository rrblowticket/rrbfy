import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import {
  handleMetaManageGet,
  handleMetaManagePost,
  type AuditLogInput,
  type ManageServiceDeps,
} from "@/lib/meta/manage-service";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function buildDeps(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): ManageServiceDeps {
  return {
    userId,
    async resolveDashboard(requestedDashboardId) {
      const { activeDashboardId } = await resolveActiveDashboard(supabase, requestedDashboardId);
      return activeDashboardId;
    },
    async resolveScopedAccount({ userId: uid, dashboardId, accountRecordId, externalAccountId }) {
      let query = supabase
        .from("ad_accounts")
        .select("id,account_id,name,access_token,status")
        .eq("user_id", uid)
        .eq("dashboard_id", dashboardId)
        .eq("platform", "meta");

      if (accountRecordId) {
        query = query.eq("id", accountRecordId);
      }
      if (externalAccountId) {
        query = query.eq("account_id", externalAccountId);
      }

      const { data } = await query.maybeSingle();
      if (!data || data.status === "inactive" || !data.access_token) return null;

      return {
        recordId: String(data.id),
        externalAccountId: String(data.account_id),
        accountName: String(data.name ?? data.account_id),
        accessToken: String(data.access_token),
      };
    },
    async writeAuditLog(entry: AuditLogInput) {
      const admin = createAdminClient();
      if (!admin) {
        return {
          ok: false,
          error: "Auditoria indisponível: credencial de servidor (service_role) não configurada.",
        };
      }
      const { error } = await admin.from("meta_management_audit_logs").insert({
        ...entry,
        error_code: entry.error_code ?? null,
      });
      if (error) {
        return {
          ok: false,
          error: "Falha ao registrar auditoria da operação no servidor.",
        };
      }
      return { ok: true };
    },
  };
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const result = await handleMetaManageGet(new URL(request.url), buildDeps(supabase, user.id));
  return reply(result.body, result.status);
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reply({ ok: false, error: "Origem da solicitação inválida." }, 403);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") {
    return reply({ ok: false, error: "Corpo da solicitação inválido." }, 400);
  }

  const result = await handleMetaManagePost(raw, buildDeps(supabase, user.id));
  return reply(result.body, result.status);
}
