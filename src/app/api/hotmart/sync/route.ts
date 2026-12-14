import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { syncHotmartSalesForUser } from "@/lib/webhooks/hotmart-sync";
import { repairHotmartOrdersForUser } from "@/lib/webhooks/normalize";

export async function POST() {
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

  const [result] = await Promise.all([
    syncHotmartSalesForUser(supabase, user.id, {
      force: true,
      daysBack: 30,
    }),
    repairHotmartOrdersForUser(supabase, user.id),
  ]);

  return NextResponse.json({
    ok: !result.error,
    ...result,
    syncedAt: new Date().toISOString(),
  });
}
