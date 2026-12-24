import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { CAPI_LOG_EVENT, readCapiDiagnostic } from "@/lib/meta/capi-diagnostic";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);
  const dashboardId = new URL(request.url).searchParams.get("dashboardId")?.trim();
  if (!dashboardId) return reply({ ok: false, error: "Selecione um dashboard." }, 400);

  const { data: dashboard, error: dashboardError } = await supabase
    .from("dashboards").select("id").eq("id", dashboardId).eq("user_id", user.id).maybeSingle();
  if (dashboardError || !dashboard) return reply({ ok: false, error: "Dashboard indisponível." }, 404);

  const { data, error } = await supabase
    .from("webhook_events")
    .select("id,created_at,payload")
    .eq("user_id", user.id)
    .eq("payload->>dashboardId", dashboardId)
    .eq("event_type", CAPI_LOG_EVENT)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return reply({ ok: false, error: "Histórico CAPI indisponível." }, 500);

  const results = (data ?? []).flatMap((row) => {
    const summary = readCapiDiagnostic(row.payload);
    return summary ? [{ ...summary, id: String(row.id), createdAt: String(row.created_at) }] : [];
  });
  return reply({ ok: true, results });
}
