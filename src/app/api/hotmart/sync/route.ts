import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { syncHotmartSalesForUser } from "@/lib/webhooks/hotmart-sync";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";

export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json(
      { ok: false, error: "Supabase não configurado." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 },
    );
  }

  const body = await request.json().catch(() => ({})) as { dashboardId?: string; dashboard_id?: string };
  const requestedId = body.dashboardId || body.dashboard_id || null;
  const { activeDashboardId } = await resolveActiveDashboard(supabase, requestedId);
  if (!activeDashboardId || (requestedId && requestedId !== activeDashboardId)) {
    return NextResponse.json({ ok: false, error: "Dashboard inválido." }, { status: 404 });
  }
  const result = await syncHotmartSalesForUser(supabase, user.id, {
    dashboardId: activeDashboardId, force: true, daysBack: 30,
  });

  return NextResponse.json({
    ok: !result.error,
    ...result,
    syncedAt: new Date().toISOString(),
  });
}
