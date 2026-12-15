import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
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
      profiles: [],
      experiments: [],
    });
  }

  return NextResponse.json({
    ok: true,
    migrationPending: false,
    profiles: profRes.data ?? [],
    experiments: expRes.data ?? [],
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

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const explicitDashboard = body.dashboardId ? String(body.dashboardId) : null;
  const { activeDashboardId } = await resolveActiveDashboard(supabase, explicitDashboard);

  if (action === "save_profile") {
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

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
