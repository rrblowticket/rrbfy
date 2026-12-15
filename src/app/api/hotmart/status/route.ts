import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { probeHotmartIntegrationHealth } from "@/lib/webhooks/hotmart-sync";

export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const queryDashId = url.searchParams.get("dashboardId")?.trim() || null;
  const { activeDashboardId } = await resolveActiveDashboard(supabase, queryDashId);

  const health = await probeHotmartIntegrationHealth(
    supabase,
    user.id,
    activeDashboardId,
  );

  return NextResponse.json({
    ok: true,
    health,
    checkedAt: new Date().toISOString(),
  });
}
