import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard, loadDashboardAdAccounts } from "@/lib/data/active-dashboard";
import { validLowTicket } from "@/lib/diagnostico/low-ticket";
import { normalizeProfile } from "@/lib/diagnostico/profiles";
import type {
  DiagnosticBenchmarks,
  DiagnosticSufficiency,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  return /does not exist|schema cache/i.test(err.message ?? "");
}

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
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const url = new URL(request.url);
  const explicitDashboard = url.searchParams.get("dashboardId");
  const { activeDashboardId } = await resolveActiveDashboard(supabase, explicitDashboard);

  const profQuery = activeDashboardId
    ? supabase
        .from("product_financial_profiles")
        .select("*")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .order("updated_at", { ascending: false })
    : supabase
        .from("product_financial_profiles")
        .select("*")
        .eq("user_id", user.id)
        .is("dashboard_id", null)
        .order("updated_at", { ascending: false });

  const expQuery = activeDashboardId
    ? supabase
        .from("campaign_experiments")
        .select("*")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .order("created_at", { ascending: false })
        .limit(50)
    : supabase
        .from("campaign_experiments")
        .select("*")
        .eq("user_id", user.id)
        .is("dashboard_id", null)
        .order("created_at", { ascending: false })
        .limit(50);

  const [profRes, expRes] = await Promise.all([profQuery, expQuery]);
  if (isMissingTableError(profRes.error) || isMissingTableError(expRes.error)) {
    return NextResponse.json({
      ok: true,
      migrationPending: true,
      migration009Pending: true,
      profiles: [],
      experiments: [],
      testRounds: [],
      preferences: [],
    });
  }

  const roundsQuery = activeDashboardId
    ? supabase
        .from("diagnostic_test_rounds")
        .select("*")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .order("started_at", { ascending: false })
        .limit(50)
    : supabase
        .from("diagnostic_test_rounds")
        .select("*")
        .eq("user_id", user.id)
        .order("started_at", { ascending: false })
        .limit(50);

  const prefsQuery = supabase
    .from("diagnostic_user_preferences")
    .select("*")
    .eq("user_id", user.id);

  const [roundsRes, prefsRes] = await Promise.all([roundsQuery, prefsQuery]);
  const migration009Pending =
    isMissingTableError(roundsRes.error) || isMissingTableError(prefsRes.error);

  return NextResponse.json({
    ok: true,
    migrationPending: false,
    migration009Pending,
    profiles: profRes.data ?? [],
    experiments: expRes.data ?? [],
    testRounds: migration009Pending ? [] : (roundsRes.data ?? []),
    preferences: migration009Pending ? [] : (prefsRes.data ?? []),
  });
}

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
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  let body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const explicitDashboard = body.dashboardId ? String(body.dashboardId) : null;
  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(supabase, explicitDashboard);
  if (explicitDashboard && explicitDashboard !== activeDashboardId) {
    return NextResponse.json({ ok: false, error: "Dashboard não autorizado." }, { status: 403 });
  }

  if (action === "save_profile") {
    if (body.profile && typeof body.profile === "object" && !Array.isArray(body.profile)) {
      body = { ...body, ...(body.profile as Record<string, unknown>) };
    }
    const invalid = (key: string, min: number, max = 999999999) => {
      const v = body[key];
      return v !== undefined && v !== null && v !== "" &&
        (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max);
    };
    const baseline = (body.benchmarks as DiagnosticBenchmarks | undefined)?.lowTicket;
    if ((body.dashboardId != null && body.dashboardId !== activeDashboardId) ||
      (baseline !== undefined && !validLowTicket(baseline)) ||
      invalid("targetMarginPct", 0, 99) || invalid("netRevenuePerOrder", 0) ||
      invalid("additionalVariableCost", 0) || invalid("mediaCostMultiplier", 1, 99) ||
      invalid("cpaTarget", 0.01) || invalid("adTestLimit", 0.01) || invalid("campaignTestLimit", 0.01)) {
      return NextResponse.json({ ok: false, error: "Parâmetros financeiros inválidos." }, { status: 400 });
    }
    const key = String(body.productKey ?? "default");
    if (key.startsWith("campaign:")) {
      const id = key.slice(9);
      if (!activeDashboardId || !/^\d+$/.test(id)) {
        return NextResponse.json({ ok: false, error: "Campanha inválida." }, { status: 400 });
      }
      const { accounts } = await loadDashboardAdAccounts(supabase, activeDashboardId, isDefaultDashboard);
      const ids = accounts.filter(a => a.platform === "meta").map(a => a.id);
      if (!ids.length) return NextResponse.json({ ok: false, error: "Conta não autorizada." }, { status: 403 });
      const { data, error } = await supabase.from("meta_metrics").select("campaign_id")
        .in("ad_account_id", ids).eq("campaign_id", id).limit(1);
      if (error || !data?.length) return NextResponse.json({ ok: false, error: "Campanha não localizada neste dashboard." }, { status: 403 });
    }
    const normalized = normalizeProfile({
      productKey: String(body.productKey || "default").trim() || "default",
      productName: String(body.productName || "Produto padrão").trim() || "Produto padrão",
      externalProductId: body.externalProductId ? String(body.externalProductId).trim() : null,
      offerCodes: Array.isArray(body.offerCodes)
        ? body.offerCodes.map((s) => String(s).trim()).filter(Boolean)
        : [],
      planPrices: Array.isArray(body.planPrices)
        ? body.planPrices.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
        : [],
      netRevenuePerOrder:
        body.netRevenuePerOrder !== undefined &&
        body.netRevenuePerOrder !== null &&
        String(body.netRevenuePerOrder).trim() !== ""
          ? Number(body.netRevenuePerOrder)
          : null,
      targetMarginPct: Number(body.targetMarginPct ?? 20),
      additionalVariableCost: Number(body.additionalVariableCost ?? 0),
      mediaCostMultiplier: Math.max(1, Number(body.mediaCostMultiplier ?? 1) || 1),
      cpaTarget:
        body.cpaTarget !== undefined &&
        body.cpaTarget !== null &&
        String(body.cpaTarget).trim() !== ""
          ? Number(body.cpaTarget)
          : null,
      adTestLimit:
        body.adTestLimit !== undefined &&
        body.adTestLimit !== null &&
        String(body.adTestLimit).trim() !== ""
          ? Number(body.adTestLimit)
          : null,
      campaignTestLimit:
        body.campaignTestLimit !== undefined &&
        body.campaignTestLimit !== null &&
        String(body.campaignTestLimit).trim() !== ""
          ? Number(body.campaignTestLimit)
          : null,
      limitIsMediaOnly: body.limitIsMediaOnly !== false,
      attributionWindowDays: Number(body.attributionWindowDays ?? 7),
      lossTolerance: Number(body.lossTolerance ?? 0),
      commercialCoverageStart: body.commercialCoverageStart
        ? String(body.commercialCoverageStart).slice(0, 10)
        : null,
      isReferenceActivated: body.isReferenceActivated !== false,
      referenceNotes: body.referenceNotes ? String(body.referenceNotes) : null,
      benchmarks: (body.benchmarks as DiagnosticBenchmarks | undefined) ?? undefined,
      sufficiency: (body.sufficiency as DiagnosticSufficiency | undefined) ?? undefined,
    } as Partial<ProductFinancialProfileInput>);

    const existingQuery = activeDashboardId
      ? supabase
          .from("product_financial_profiles")
          .select("id")
          .eq("user_id", user.id)
          .eq("dashboard_id", activeDashboardId)
          .eq("product_key", normalized.productKey)
          .maybeSingle()
      : supabase
          .from("product_financial_profiles")
          .select("id")
          .eq("user_id", user.id)
          .is("dashboard_id", null)
          .eq("product_key", normalized.productKey)
          .maybeSingle();

    const { data: existing, error: selErr } = await existingQuery;
    if (isMissingTableError(selErr)) {
      return NextResponse.json({
        ok: true,
        migrationPending: true,
        profile: { ...normalized, dashboardId: activeDashboardId },
      });
    }

    if (selErr) return NextResponse.json({ ok: false, error: "Não foi possível consultar a configuração." }, { status: 500 });
    const rowPayload: Record<string, unknown> = {
      user_id: user.id,
      dashboard_id: activeDashboardId,
      product_key: normalized.productKey,
      product_name: normalized.productName,
      external_product_id: normalized.externalProductId ?? null,
      offer_codes: normalized.offerCodes,
      plan_prices: normalized.planPrices,
      net_revenue_per_order: normalized.netRevenuePerOrder,
      target_margin_pct: normalized.targetMarginPct,
      additional_variable_cost: normalized.additionalVariableCost,
      media_cost_multiplier: normalized.mediaCostMultiplier,
      cpa_target: normalized.cpaTarget,
      ad_test_limit: normalized.adTestLimit,
      campaign_test_limit: normalized.campaignTestLimit,
      limit_is_media_only: normalized.limitIsMediaOnly,
      attribution_window_days: normalized.attributionWindowDays,
      loss_tolerance: normalized.lossTolerance,
      commercial_coverage_start: normalized.commercialCoverageStart ?? null,
      is_reference_activated: normalized.isReferenceActivated,
      reference_notes: normalized.referenceNotes ?? null,
      benchmarks: normalized.benchmarks,
      sufficiency: normalized.sufficiency,
      updated_at: new Date().toISOString(),
    };

    if (existing?.id) {
      const { error: updErr } = await supabase
        .from("product_financial_profiles")
        .update(rowPayload)
        .eq("id", existing.id)
        .eq("user_id", user.id);
      if (updErr) {
        return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
      }
    } else {
      const { error: insErr } = await supabase
        .from("product_financial_profiles")
        .insert(rowPayload);
      if (isMissingTableError(insErr)) {
        return NextResponse.json({
          ok: true,
          migrationPending: true,
          profile: { ...normalized, dashboardId: activeDashboardId },
        });
      }
      if (insErr) {
        return NextResponse.json({ ok: false, error: insErr.message }, { status: 500 });
      }
    }

    return NextResponse.json({
      ok: true,
      migrationPending: false,
      profile: { ...normalized, dashboardId: activeDashboardId },
    });
  }

  if (action === "create_experiment") {
    const hypothesis = String(body.hypothesis ?? "").trim();
    if (!hypothesis) {
      return NextResponse.json(
        { ok: false, error: "Informe a hipótese do teste." },
        { status: 400 },
      );
    }

    const row: Record<string, unknown> = {
      user_id: user.id,
      dashboard_id: activeDashboardId,
      campaign_id: body.campaignId ? String(body.campaignId).trim() : null,
      adset_id: body.adsetId ? String(body.adsetId).trim() : null,
      ad_id: body.adId ? String(body.adId).trim() : null,
      hypothesis,
      creative_name: body.creativeName ? String(body.creativeName).trim() : null,
      hook_description: body.hookDescription ? String(body.hookDescription).trim() : null,
      persona_target: body.personaTarget ? String(body.personaTarget).trim() : null,
      attracted_audience_note: body.attractedAudienceNote
        ? String(body.attractedAudienceNote).trim()
        : null,
      page_version: body.pageVersion ? String(body.pageVersion).trim() : null,
      started_at: body.startedAt
        ? String(body.startedAt).slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      max_investment:
        body.maxInvestment !== undefined &&
        body.maxInvestment !== null &&
        String(body.maxInvestment).trim() !== ""
          ? Number(body.maxInvestment)
          : null,
      budget_mode: body.budgetMode ? String(body.budgetMode).trim() : null,
      change_made: body.changeMade ? String(body.changeMade).trim() : null,
      outcome_status: "running",
      result_notes: body.resultNotes ? String(body.resultNotes).trim() : null,
    };

    const { data, error } = await supabase
      .from("campaign_experiments")
      .insert(row)
      .select("*")
      .single();

    if (isMissingTableError(error)) {
      return NextResponse.json({ ok: true, migrationPending: true });
    }
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, migrationPending: false, experiment: data });
  }

  if (action === "update_experiment") {
    const id = String(body.id ?? "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID ausente." }, { status: 400 });
    }
    const allowedStatuses = ["running", "promising", "winner", "paused", "inconclusive"];
    const nextStatus = String(body.outcomeStatus ?? "running");
    const patch: Record<string, unknown> = {
      outcome_status: allowedStatuses.includes(nextStatus) ? nextStatus : "running",
      result_notes: body.resultNotes !== undefined ? String(body.resultNotes ?? "") : undefined,
      change_made: body.changeMade !== undefined ? String(body.changeMade ?? "") : undefined,
    };

    const { error } = await supabase
      .from("campaign_experiments")
      .update(patch)
      .eq("id", id)
      .eq("user_id", user.id);

    if (isMissingTableError(error)) {
      return NextResponse.json({ ok: true, migrationPending: true });
    }
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "delete_experiment") {
    const id = String(body.id ?? "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID ausente." }, { status: 400 });
    }
    const { error } = await supabase
      .from("campaign_experiments")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (isMissingTableError(error)) {
      return NextResponse.json({ ok: true, migrationPending: true });
    }
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "save_test_round") {
    const { activeDashboardId } = await resolveActiveDashboard(
      supabase,
      typeof body.dashboardId === "string" ? body.dashboardId : null,
    );
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : null;
    const name = String(body.name ?? "").trim();
    const startedAt = String(body.startedAt ?? "").trim().slice(0, 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(startedAt)) {
      return NextResponse.json(
        { ok: false, error: "Informe o nome da rodada e a data de início (YYYY-MM-DD)." },
        { status: 400 },
      );
    }

    const participantAdKeys = Array.isArray(body.participantAdKeys)
      ? body.participantAdKeys.map((k) => String(k).trim()).filter(Boolean)
      : [];
    const allowedRoundStatuses = ["running", "completed", "paused", "inconclusive"] as const;
    const rawRoundStatus = String(body.status ?? "running");
    const status = allowedRoundStatuses.includes(
      rawRoundStatus as (typeof allowedRoundStatuses)[number],
    )
      ? rawRoundStatus
      : "running";

    const numOrNull = (val: unknown): number | null => {
      if (val === null || val === undefined || val === "") return null;
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    const payload = {
      user_id: user.id,
      dashboard_id: activeDashboardId,
      name,
      product_key:
        typeof body.productKey === "string" && body.productKey.trim()
          ? body.productKey.trim()
          : (activeDashboardId ?? "default"),
      product_name:
        typeof body.productName === "string" && body.productName.trim()
          ? body.productName.trim()
          : null,
      account_id:
        typeof body.accountId === "string" && body.accountId.trim()
          ? body.accountId.trim()
          : null,
      campaign_id:
        typeof body.campaignId === "string" && body.campaignId.trim()
          ? body.campaignId.trim()
          : null,
      participant_ad_keys: participantAdKeys,
      started_at: startedAt,
      ended_at:
        typeof body.endedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.endedAt.trim())
          ? body.endedAt.trim()
          : null,
      status,
      cpa_target: numOrNull(body.cpaTarget),
      ad_spend_limit: numOrNull(body.adSpendLimit),
      total_spend_limit: numOrNull(body.totalSpendLimit),
      planned_daily_budget_per_ad: numOrNull(body.plannedDailyBudgetPerAd),
      planned_days:
        body.plannedDays !== null && body.plannedDays !== undefined && body.plannedDays !== ""
          ? Math.max(1, Math.round(Number(body.plannedDays)))
          : null,
      hypothesis: typeof body.hypothesis === "string" ? body.hypothesis.trim() || null : null,
      notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
      updated_at: new Date().toISOString(),
    };

    if (id) {
      const { data, error } = await supabase
        .from("diagnostic_test_rounds")
        .update(payload)
        .eq("id", id)
        .eq("user_id", user.id)
        .select("*")
        .single();
      if (isMissingTableError(error)) {
        return NextResponse.json(
          {
            ok: false,
            migration009Pending: true,
            error: "Aplique a migração 009_diagnostico_v2_rounds.sql para salvar rodadas no banco.",
          },
          { status: 409 },
        );
      }
      if (error) {
        return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, round: data });
    }

    const { data, error } = await supabase
      .from("diagnostic_test_rounds")
      .insert(payload)
      .select("*")
      .single();
    if (isMissingTableError(error)) {
      return NextResponse.json(
        {
          ok: false,
          migration009Pending: true,
          error: "Aplique a migração 009_diagnostico_v2_rounds.sql para salvar rodadas no banco.",
        },
        { status: 409 },
      );
    }
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, round: data });
  }

  if (action === "delete_test_round") {
    const id = String(body.id ?? "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID da rodada ausente." }, { status: 400 });
    }
    const { error } = await supabase
      .from("diagnostic_test_rounds")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (isMissingTableError(error)) {
      return NextResponse.json({ ok: true, migration009Pending: true });
    }
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "save_preferences") {
    const dashboardKey =
      typeof body.dashboardId === "string" && body.dashboardId.trim()
        ? body.dashboardId.trim()
        : "default";
    const preferences =
      body.preferences && typeof body.preferences === "object" && !Array.isArray(body.preferences)
        ? (body.preferences as Record<string, unknown>)
        : {};
    const { error } = await supabase.from("diagnostic_user_preferences").upsert(
      {
        user_id: user.id,
        dashboard_key: dashboardKey,
        preferences,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,dashboard_key" },
    );
    if (isMissingTableError(error)) {
      return NextResponse.json({ ok: true, migration009Pending: true });
    }
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}

