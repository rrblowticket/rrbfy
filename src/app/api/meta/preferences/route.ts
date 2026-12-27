import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import type { MetaLevel } from "@/lib/data/meta";
import { META_COLUMNS_MAP, type MetaColumnId } from "@/components/meta/meta-columns-config";

const LEVELS: readonly MetaLevel[] = ["accounts", "campaigns", "adsets", "ads"];

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function isMissingTableError(err: { code?: string } | null): boolean {
  return Boolean(err && (err.code === "42P01" || err.code === "PGRST205"));
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: true, preferences: {}, showCreatives: false, migrationPending: false });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const url = new URL(request.url);
  const requestedDash = url.searchParams.get("dashboardId")?.trim() || null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return reply({ ok: false, error: "Dashboard inválido." }, 404);
  }

  const { data, error } = await supabase
    .from("user_meta_ui_preferences")
    .select("level,visible_columns,show_creatives")
    .eq("user_id", user.id)
    .eq("dashboard_id", dashboardId);

  if (isMissingTableError(error)) {
    return reply({ ok: true, preferences: {}, showCreatives: false, migrationPending: true });
  }
  if (error) {
    return reply({ ok: false, error: "Não foi possível carregar as preferências." }, 500);
  }

  const preferences: Partial<Record<MetaLevel, MetaColumnId[]>> = {};
  let showCreatives = false;
  for (const row of data ?? []) {
    const lvl = String(row.level) as MetaLevel;
    if (!LEVELS.includes(lvl)) continue;
    const cols = Array.isArray(row.visible_columns)
      ? (row.visible_columns as string[]).filter((c): c is MetaColumnId =>
          META_COLUMNS_MAP.has(c as MetaColumnId),
        )
      : [];
    if (cols.length > 0) preferences[lvl] = cols;
    if (lvl === "ads" && Boolean(row.show_creatives)) showCreatives = true;
  }

  return reply({ ok: true, preferences, showCreatives, migrationPending: false });
}

export async function PUT(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: true, persistedToServer: false, migrationPending: false });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") {
    return reply({ ok: false, error: "Corpo inválido." }, 400);
  }

  const requestedDash = typeof raw.dashboardId === "string" ? raw.dashboardId.trim() : null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return reply({ ok: false, error: "Dashboard inválido." }, 404);
  }

  const level = String(raw.level ?? "") as MetaLevel;
  if (!LEVELS.includes(level)) {
    return reply({ ok: false, error: "Nível inválido." }, 400);
  }

  const cols = Array.isArray(raw.visibleColumns)
    ? Array.from(
        new Set(
          (raw.visibleColumns as unknown[]).filter(
            (c): c is MetaColumnId =>
              typeof c === "string" && META_COLUMNS_MAP.has(c as MetaColumnId),
          ),
        ),
      )
    : [];

  const patch: Record<string, unknown> = {
    user_id: user.id,
    dashboard_id: dashboardId,
    level,
    updated_at: new Date().toISOString(),
  };
  if (cols.length > 0) patch.visible_columns = cols;
  if (typeof raw.showCreatives === "boolean") patch.show_creatives = raw.showCreatives;

  const { error } = await supabase
    .from("user_meta_ui_preferences")
    .upsert(patch, { onConflict: "user_id,dashboard_id,level" });

  if (isMissingTableError(error)) {
    return reply({ ok: true, persistedToServer: false, migrationPending: true });
  }
  if (error) {
    return reply({ ok: false, error: "Não foi possível salvar as preferências." }, 500);
  }

  return reply({ ok: true, persistedToServer: true, migrationPending: false });
}
