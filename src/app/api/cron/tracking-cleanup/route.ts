import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

/**
 * GET /api/cron/tracking-cleanup
 * Executes `public.purge_expired_tracking_contexts()` to physically delete
 * expired attribution contexts, old test sessions, and stale rate-limit buckets.
 * Secured by `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim() || "";
  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET não configurado." },
      { status: 503 },
    );
  }
  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Não autorizado." }, { status: 401 });
  }
  if (!isAdminConfigured) {
    return NextResponse.json(
      { ok: false, error: "Banco administrativo não configurado." },
      { status: 503 },
    );
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("purge_expired_tracking_contexts");
  if (error) {
    return NextResponse.json(
      { ok: false, error: "Falha ao executar limpeza de contextos expirados." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, result: data ?? null });
}
