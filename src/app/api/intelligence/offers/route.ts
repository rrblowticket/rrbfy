import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import {
  computeObservedOrderMetrics,
  sanitizeOfferInput,
  type IntelligenceOfferConfig,
  type ObservedOrderInput,
} from "@/lib/intelligence/calculations";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /intelligence_offers.*does not exist|schema cache/i.test(String(error.message ?? ""))
  );
}

function mapDbRowToOffer(row: Record<string, unknown>): IntelligenceOfferConfig {
  return sanitizeOfferInput(row);
}

function mapOfferToDbPatch(
  offer: IntelligenceOfferConfig,
  userId: string,
  dashboardId: string,
) {
  return {
    user_id: userId,
    dashboard_id: dashboardId,
    offer_name: offer.offerName,
    linked_product_name: offer.linkedProductName,
    sales_platform: offer.salesPlatform,
    ad_account_id: offer.adAccountId,
    currency: offer.currency,
    data_source: offer.dataSource,
    main_price: offer.mainPrice,
    estimated_avg_ticket: offer.estimatedAvgTicket,
    net_percent: offer.netPercent,
    revenue_is_already_net: offer.revenueIsAlreadyNet,
    platform_fee_percent: offer.platformFeePercent,
    platform_fee_fixed: offer.platformFeeFixed,
    tax_percent: offer.taxPercent,
    other_cost_per_sale: offer.otherCostPerSale,
    desired_margin_percent: offer.desiredMarginPercent,
    test_spend_limit: offer.testSpendLimit,
    min_data_spend: offer.minDataSpend,
    min_data_clicks: offer.minDataClicks,
    min_data_purchases: offer.minDataPurchases,
    baseline_params: offer.baselineParams,
    thresholds: offer.thresholds,
    updated_at: new Date().toISOString(),
  };
}

async function verifyAdAccountOwnership(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  dashboardId: string,
  adAccountId: string | null,
): Promise<boolean> {
  if (!adAccountId) return true;
  const { data } = await supabase
    .from("ad_accounts")
    .select("id")
    .eq("id", adAccountId)
    .eq("user_id", userId)
    .eq("dashboard_id", dashboardId)
    .maybeSingle();
  return Boolean(data?.id);
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({
      ok: true,
      offers: [],
      products: [],
      adAccounts: [],
      observedByProduct: {},
      observedAll: null,
      migrationPending: false,
      supabaseConfigured: false,
    });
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

  const [offersRes, accountsRes, ordersRes] = await Promise.all([
    supabase
      .from("intelligence_offers")
      .select("*")
      .eq("user_id", user.id)
      .eq("dashboard_id", dashboardId)
      .order("updated_at", { ascending: false }),
    supabase
      .from("ad_accounts")
      .select("id,name,account_id,platform,status")
      .eq("user_id", user.id)
      .eq("dashboard_id", dashboardId)
      .order("name", { ascending: true }),
    supabase
      .from("sales_orders")
      .select("external_order_id,product_name,status,gross_amount,net_amount,platform")
      .eq("dashboard_id", dashboardId)
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const migrationPending = isMissingTableError(offersRes.error);
  const offers = migrationPending
    ? []
    : (offersRes.data ?? []).map((row) => mapDbRowToOffer(row as Record<string, unknown>));

  const adAccounts = (accountsRes.data ?? []).map((a) => ({
    id: String(a.id),
    name: String(a.name ?? a.account_id ?? "Conta"),
    externalId: String(a.account_id ?? ""),
    platform: String(a.platform ?? "meta"),
    status: String(a.status ?? "active"),
  }));

  const rawOrders = (ordersRes.data ?? []) as Array<
    ObservedOrderInput & { platform?: string | null }
  >;

  const productsMap = new Map<string, { name: string; platform: string }>();
  const ordersByProduct = new Map<string, ObservedOrderInput[]>();
  for (const order of rawOrders) {
    const pName = String(order.product_name ?? "").trim();
    if (!pName) continue;
    const pPlatform = String(order.platform ?? "hotmart").toLowerCase();
    if (!productsMap.has(pName)) {
      productsMap.set(pName, { name: pName, platform: pPlatform });
    }
    const list = ordersByProduct.get(pName) ?? [];
    list.push(order);
    ordersByProduct.set(pName, list);
  }

  const observedByProduct: Record<string, ReturnType<typeof computeObservedOrderMetrics>> = {};
  for (const [pName, list] of ordersByProduct.entries()) {
    observedByProduct[pName] = computeObservedOrderMetrics(list, 5);
  }

  return reply({
    ok: true,
    dashboardId,
    offers,
    products: Array.from(productsMap.values()),
    adAccounts,
    observedByProduct,
    observedAll: computeObservedOrderMetrics(rawOrders, 5),
    migrationPending,
    supabaseConfigured: true,
  });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: false, error: "Supabase não configurado." }, 503);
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

  const offer = sanitizeOfferInput(raw);
  const validAccount = await verifyAdAccountOwnership(
    supabase,
    user.id,
    dashboardId,
    offer.adAccountId,
  );
  if (!validAccount) {
    return reply({ ok: false, error: "Conta de anúncios inválida para este dashboard." }, 403);
  }

  const { data, error } = await supabase
    .from("intelligence_offers")
    .insert(mapOfferToDbPatch(offer, user.id, dashboardId))
    .select("*")
    .single();

  if (isMissingTableError(error)) {
    return reply(
      {
        ok: false,
        migrationPending: true,
        error: "Aguardando aplicação da migration 017_intelligence_offers.sql no banco.",
      },
      503,
    );
  }
  if (error) {
    if (error.code === "23505") {
      return reply({ ok: false, error: "Já existe uma oferta com este nome neste dashboard." }, 409);
    }
    return reply({ ok: false, error: "Não foi possível criar a oferta." }, 500);
  }

  return reply({ ok: true, offer: mapDbRowToOffer(data as Record<string, unknown>) }, 201);
}

export async function PUT(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: false, error: "Supabase não configurado." }, 503);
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

  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) return reply({ ok: false, error: "ID da oferta obrigatório." }, 400);

  const requestedDash = typeof raw.dashboardId === "string" ? raw.dashboardId.trim() : null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return reply({ ok: false, error: "Dashboard inválido." }, 404);
  }

  const offer = sanitizeOfferInput(raw);
  const validAccount = await verifyAdAccountOwnership(
    supabase,
    user.id,
    dashboardId,
    offer.adAccountId,
  );
  if (!validAccount) {
    return reply({ ok: false, error: "Conta de anúncios inválida para este dashboard." }, 403);
  }

  const { data, error } = await supabase
    .from("intelligence_offers")
    .update(mapOfferToDbPatch(offer, user.id, dashboardId))
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("dashboard_id", dashboardId)
    .select("*")
    .maybeSingle();

  if (isMissingTableError(error)) {
    return reply(
      {
        ok: false,
        migrationPending: true,
        error: "Aguardando aplicação da migration 017_intelligence_offers.sql no banco.",
      },
      503,
    );
  }
  if (error) {
    if (error.code === "23505") {
      return reply({ ok: false, error: "Já existe outra oferta com este nome neste dashboard." }, 409);
    }
    return reply({ ok: false, error: "Não foi possível atualizar a oferta." }, 500);
  }
  if (!data) {
    return reply({ ok: false, error: "Oferta não encontrada neste dashboard." }, 404);
  }

  return reply({ ok: true, offer: mapDbRowToOffer(data as Record<string, unknown>) });
}

export async function DELETE(request: Request) {
  if (!isSupabaseConfigured) {
    return reply({ ok: false, error: "Supabase não configurado." }, 503);
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim() || "";
  if (!id) return reply({ ok: false, error: "ID da oferta obrigatório." }, 400);

  const requestedDash = url.searchParams.get("dashboardId")?.trim() || null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return reply({ ok: false, error: "Dashboard inválido." }, 404);
  }

  const { error } = await supabase
    .from("intelligence_offers")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("dashboard_id", dashboardId);

  if (isMissingTableError(error)) {
    return reply(
      {
        ok: false,
        migrationPending: true,
        error: "Aguardando aplicação da migration 017_intelligence_offers.sql no banco.",
      },
      503,
    );
  }
  if (error) {
    return reply({ ok: false, error: "Não foi possível excluir a oferta." }, 500);
  }

  return reply({ ok: true });
}
