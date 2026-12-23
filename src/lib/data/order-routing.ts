import type { SupabaseClient } from "@supabase/supabase-js";
import { extractTestShortId, parseTrackingString } from "@/lib/tracking/sck";
import { rootCheckoutKey } from "@/lib/webhooks/normalize";

export type RoutableOrderLike = {
  external_order_id?: string | null;
  platform: string;
  product_name?: string | null;
  utm_campaign?: string | null;
  utm_term?: string | null;
  sck?: string | null;
  xcod?: string | null;
  dashboard_id?: string | null;
};

export type OrderRoutingContext = {
  testDashboardByShortId: Map<string, string>;
  campaignIdToDashboard: Map<string, string>;
  campaignNameToDashboard: Map<string, string>;
  pixelProductToDashboard: Map<string, string>;
  learnedProductToDashboard: Map<string, string>;
  checkoutRootToDashboard: Map<string, string>;
  dashboardStems: Array<{ dashId: string; stem: string }>;
  platformWebhooksByDashboard: Map<string, Set<string>>;
  defaultDashboardId: string | null;
};

const GENERIC_PRODUCT_NAMES = new Set([
  "produto hotmart",
  "produto kiwify",
  "produto cakto",
  "produto kirvano",
  "venda mercado pago",
  "produto sem nome",
]);

const GENERIC_DASHBOARD_STEMS = new Set([
  "principal",
  "padrao",
  "default",
  "geral",
  "teste",
  "meu",
  "minha",
  "dashboard",
  "painel",
]);

export function normalizeKey(v: string | null | undefined): string {
  return (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizeAsciiStem(v: string | null | undefined): string {
  return (v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function extractDashboardProductStem(dashName: string | null | undefined): string | null {
  const cleaned = normalizeAsciiStem(dashName)
    .replace(/^(?:dashboard|painel|funil|projeto|produto|oferta|conta)\s+/, "")
    .trim();
  if (cleaned.length < 4 || GENERIC_DASHBOARD_STEMS.has(cleaned)) {
    return null;
  }
  return cleaned;
}

function matchDashboardByProductStem(
  productName: string | null | undefined,
  stems: Array<{ dashId: string; stem: string }>,
): string | null {
  const prodNorm = normalizeAsciiStem(productName);
  if (!prodNorm || prodNorm.length < 4 || GENERIC_PRODUCT_NAMES.has(normalizeKey(productName))) {
    return null;
  }
  const matched = new Set<string>();
  for (const s of stems) {
    if (
      prodNorm.includes(s.stem) ||
      (prodNorm.length >= 5 && s.stem.includes(prodNorm))
    ) {
      matched.add(s.dashId);
    }
  }
  return matched.size === 1 ? Array.from(matched)[0] : null;
}

export function splitMetaCampaign(raw: string | null | undefined): {
  name: string | null;
  id: string | null;
} {
  if (!raw) return { name: null, id: null };
  const trimmed = raw.trim();
  if (!trimmed) return { name: null, id: null };
  const lastPipe = trimmed.lastIndexOf("|");
  if (lastPipe === -1) {
    return /^\d{8,}$/.test(trimmed)
      ? { name: null, id: trimmed }
      : { name: trimmed, id: null };
  }
  const left = trimmed.slice(0, lastPipe).trim() || null;
  const right = trimmed.slice(lastPipe + 1).trim() || null;
  if (right && /^\d{6,}$/.test(right)) {
    return { name: left, id: right };
  }
  return { name: trimmed, id: null };
}

function getCampaignCandidates(
  order: RoutableOrderLike,
): { name: string | null; id: string | null }[] {
  const list: { name: string | null; id: string | null }[] = [];
  if (order.utm_campaign) {
    list.push(splitMetaCampaign(order.utm_campaign));
  }
  const rawPipe =
    (order.sck && order.sck.includes("|") ? order.sck : null) ??
    (order.xcod && order.xcod.includes("|") ? order.xcod : null);
  if (rawPipe) {
    const parsed = parseTrackingString(rawPipe);
    if (parsed.utmCampaign) {
      list.push(splitMetaCampaign(parsed.utmCampaign));
    }
  }
  return list;
}

function addCandidate(map: Map<string, Set<string>>, key: string, dashId: string) {
  if (!key || !dashId) return;
  let set = map.get(key);
  if (!set) {
    set = new Set<string>();
    map.set(key, set);
  }
  set.add(dashId);
}

function collapseUnambiguous(candidates: Map<string, Set<string>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, set] of candidates.entries()) {
    if (set.size === 1) {
      out.set(k, Array.from(set)[0]);
    }
  }
  return out;
}

/**
 * Resolves strong attribution signals only (funnel test short id OR Meta campaign id/name).
 * Does NOT look at fallback `order.dashboard_id` or webhook defaults so learned product mappings
 * only come from verified funnel tests or Meta campaign attribution.
 */
function resolveStrongDashboardSignal(
  order: RoutableOrderLike,
  testDashboardByShortId: Map<string, string>,
  campaignIdToDashboard: Map<string, string>,
  campaignNameToDashboard: Map<string, string>,
): string | null {
  const shortId = extractTestShortId(order.utm_term, order.sck, order.xcod);
  if (shortId && testDashboardByShortId.has(shortId)) {
    return testDashboardByShortId.get(shortId)!;
  }

  for (const camp of getCampaignCandidates(order)) {
    if (camp.id && campaignIdToDashboard.has(camp.id)) {
      return campaignIdToDashboard.get(camp.id)!;
    }
    if (camp.name) {
      const nameKey = normalizeKey(camp.name);
      if (campaignNameToDashboard.has(nameKey)) {
        return campaignNameToDashboard.get(nameKey)!;
      }
    }
  }

  return null;
}

export async function loadOrderRoutingContext(
  supabase: SupabaseClient,
  userId?: string,
  sampleOrders?: RoutableOrderLike[],
): Promise<OrderRoutingContext> {
  const fetchDashboards = () => {
    let q = supabase
      .from("dashboards")
      .select("id,name,is_default,created_at")
      .order("created_at", { ascending: true });
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const fetchTests = () => {
    let q = supabase
      .from("tracking_tests")
      .select("id,details")
      .order("created_at", { ascending: false })
      .limit(100);
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const fetchAccounts = (withDash: boolean) => {
    let q = withDash
      ? supabase.from("ad_accounts").select("id,dashboard_id,selected")
      : supabase.from("ad_accounts").select("id");
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const fetchPixels = (withDash: boolean) => {
    let q = withDash
      ? supabase.from("pixels_config").select("product_name,dashboard_id")
      : supabase.from("pixels_config").select("product_name");
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const fetchProfiles = () => {
    let q = supabase
      .from("product_financial_profiles")
      .select("product_name,dashboard_id");
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const fetchWebhooks = (withDash: boolean) => {
    let q = withDash
      ? supabase.from("webhooks_config").select("platform,dashboard_id,status")
      : supabase.from("webhooks_config").select("platform,status");
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const needExtraOrders = !sampleOrders || sampleOrders.length < 50;
  const fetchRecentOrders = (withDash: boolean) => {
    if (!needExtraOrders) {
      return Promise.resolve({ data: [] as RoutableOrderLike[], error: null });
    }
    let q = withDash
      ? supabase
          .from("sales_orders")
          .select(
            "external_order_id,platform,product_name,utm_campaign,utm_term,sck,xcod,dashboard_id",
          )
      : supabase
          .from("sales_orders")
          .select("external_order_id,platform,product_name,utm_campaign,utm_term,sck,xcod");
    q = q.order("created_at", { ascending: false }).limit(150);
    if (userId) q = q.eq("user_id", userId);
    return q;
  };

  const [
    dashRes,
    testsRes,
    initialAccRes,
    initialPxRes,
    initialProfRes,
    initialWhRes,
    initialOrdRes,
  ] = await Promise.all([
    fetchDashboards(),
    fetchTests(),
    fetchAccounts(true),
    fetchPixels(true),
    fetchProfiles(),
    fetchWebhooks(true),
    fetchRecentOrders(true),
  ]);

  type AccRow = {
    id: string;
    dashboard_id?: string | null;
    selected?: boolean | null;
  };
  let accRows = (initialAccRes.data ?? []) as unknown as AccRow[];
  if (initialAccRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchAccounts(false);
    accRows = (fb.data ?? []) as unknown as AccRow[];
  }

  type PxRow = {
    product_name?: string | null;
    dashboard_id?: string | null;
  };
  let pxRows = (initialPxRes.data ?? []) as unknown as PxRow[];
  if (initialPxRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchPixels(false);
    pxRows = (fb.data ?? []) as unknown as PxRow[];
  }

  const profRows = initialProfRes.error
    ? []
    : ((initialProfRes.data ?? []) as unknown as PxRow[]);

  type WhRow = {
    platform: string;
    dashboard_id?: string | null;
    status?: string | null;
  };
  let whRows = (initialWhRes.data ?? []) as unknown as WhRow[];
  if (initialWhRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchWebhooks(false);
    whRows = (fb.data ?? []) as unknown as WhRow[];
  }

  let recentOrders = (initialOrdRes.data ?? []) as unknown as RoutableOrderLike[];
  if (initialOrdRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchRecentOrders(false);
    recentOrders = (fb.data ?? []) as unknown as RoutableOrderLike[];
  }

  const dashList = (dashRes.data ?? []) as {
    id: string;
    name?: string | null;
    is_default: boolean;
  }[];
  const defaultDashboardId =
    dashList.find((d) => d.is_default)?.id ?? dashList[0]?.id ?? null;

  const stemCandidates = new Map<string, Set<string>>();
  for (const d of dashList) {
    const stem = extractDashboardProductStem(d.name);
    if (stem) addCandidate(stemCandidates, stem, d.id);
  }
  const unambiguousStems = collapseUnambiguous(stemCandidates);
  const dashboardStems = Array.from(unambiguousStems.entries()).map(
    ([stem, dashId]) => ({ dashId, stem }),
  );

  const testDashboardByShortId = new Map<string, string>();
  for (const t of testsRes.data ?? []) {
    const det = (t.details ?? {}) as Record<string, unknown>;
    if (typeof det.dashboard_id === "string" && det.dashboard_id) {
      testDashboardByShortId.set(String(t.id).slice(0, 8).toLowerCase(), det.dashboard_id);
    }
  }

  const accountToDashboard = new Map<string, string>();
  const hasAnySelected = accRows.some((a) => a.selected === true);
  const activeAccRows = hasAnySelected
    ? accRows.filter((a) => a.selected === true)
    : accRows;
  for (const acc of activeAccRows) {
    const dashId = acc.dashboard_id || defaultDashboardId;
    if (dashId) accountToDashboard.set(acc.id, dashId);
  }

  const campaignIdCandidates = new Map<string, Set<string>>();
  const campaignNameCandidates = new Map<string, Set<string>>();
  const accountIds = Array.from(accountToDashboard.keys());

  if (accountIds.length > 0) {
    const { data: metaRows } = await supabase
      .from("meta_metrics")
      .select("ad_account_id,campaign_id,campaign_name")
      .in("ad_account_id", accountIds)
      .order("date", { ascending: false })
      .limit(1000);

    for (const m of metaRows ?? []) {
      const dashId = accountToDashboard.get(String(m.ad_account_id));
      if (!dashId) continue;
      if (m.campaign_id) {
        addCandidate(campaignIdCandidates, String(m.campaign_id).trim(), dashId);
      }
      if (m.campaign_name) {
        addCandidate(campaignNameCandidates, normalizeKey(String(m.campaign_name)), dashId);
      }
    }
  }

  const campaignIdToDashboard = collapseUnambiguous(campaignIdCandidates);
  const campaignNameToDashboard = collapseUnambiguous(campaignNameCandidates);

  const pixelProductCandidates = new Map<string, Set<string>>();
  for (const px of [...pxRows, ...profRows]) {
    const pKey = normalizeKey(px.product_name);
    const dashId = px.dashboard_id || defaultDashboardId;
    if (pKey && !GENERIC_PRODUCT_NAMES.has(pKey) && dashId) {
      addCandidate(pixelProductCandidates, pKey, dashId);
    }
  }
  const pixelProductToDashboard = collapseUnambiguous(pixelProductCandidates);

  const platformWebhooksByDashboard = new Map<string, Set<string>>();
  for (const wh of whRows) {
    if (wh.status === "inactive") continue;
    const dashId = wh.dashboard_id || defaultDashboardId;
    if (!dashId) continue;
    addCandidate(platformWebhooksByDashboard, String(wh.platform).toLowerCase(), dashId);
  }

  const combinedOrders = [...(sampleOrders ?? []), ...recentOrders];
  const learnedProductCandidates = new Map<string, Set<string>>();
  for (const ord of combinedOrders) {
    const pKey = normalizeKey(ord.product_name);
    if (!pKey || GENERIC_PRODUCT_NAMES.has(pKey)) continue;
    const strongDash = resolveStrongDashboardSignal(
      ord,
      testDashboardByShortId,
      campaignIdToDashboard,
      campaignNameToDashboard,
    );
    if (strongDash) {
      addCandidate(learnedProductCandidates, pKey, strongDash);
    }
  }
  const learnedProductToDashboard = collapseUnambiguous(learnedProductCandidates);

  const checkoutRootCandidates = new Map<string, Set<string>>();
  for (const ord of combinedOrders) {
    if (!ord.external_order_id) continue;
    const strongDash = resolveStrongDashboardSignal(
      ord,
      testDashboardByShortId,
      campaignIdToDashboard,
      campaignNameToDashboard,
    );
    const pKey = normalizeKey(ord.product_name);
    const resolvedOwner =
      strongDash ??
      (pKey && !GENERIC_PRODUCT_NAMES.has(pKey)
        ? (pixelProductToDashboard.get(pKey) ??
            learnedProductToDashboard.get(pKey) ??
            null)
        : null) ??
      matchDashboardByProductStem(ord.product_name, dashboardStems);
    if (resolvedOwner) {
      addCandidate(
        checkoutRootCandidates,
        rootCheckoutKey(ord.platform, ord.external_order_id),
        resolvedOwner,
      );
    }
  }
  const checkoutRootToDashboard = collapseUnambiguous(checkoutRootCandidates);

  return {
    testDashboardByShortId,
    campaignIdToDashboard,
    campaignNameToDashboard,
    pixelProductToDashboard,
    learnedProductToDashboard,
    checkoutRootToDashboard,
    dashboardStems,
    platformWebhooksByDashboard,
    defaultDashboardId,
  };
}

export function resolveOrderDashboardId(
  order: RoutableOrderLike,
  ctx: OrderRoutingContext,
): string | null {
  // Priority 1 & 2: Strong UTM / Test / Meta campaign signals always win
  const strongDash = resolveStrongDashboardSignal(
    order,
    ctx.testDashboardByShortId,
    ctx.campaignIdToDashboard,
    ctx.campaignNameToDashboard,
  );
  if (strongDash) return strongDash;

  // Priority 3: Sibling checkout inheritance (Hotmart Order Bumps HP...C1 -> HP...C2)
  if (order.external_order_id) {
    const siblingDash = ctx.checkoutRootToDashboard.get(
      rootCheckoutKey(order.platform, order.external_order_id),
    );
    if (siblingDash) return siblingDash;
  }

  // Priority 4: Product name configured in Pixel / Financial Profile / learned / dashboard title stem
  const pKey = normalizeKey(order.product_name);
  if (pKey && !GENERIC_PRODUCT_NAMES.has(pKey)) {
    if (ctx.pixelProductToDashboard.has(pKey)) {
      return ctx.pixelProductToDashboard.get(pKey)!;
    }
    if (ctx.learnedProductToDashboard.has(pKey)) {
      return ctx.learnedProductToDashboard.get(pKey)!;
    }
    const stemDash = matchDashboardByProductStem(
      order.product_name,
      ctx.dashboardStems,
    );
    if (stemDash) return stemDash;
  }

  // Priority 5: Explicit stored dashboard_id
  if (order.dashboard_id) {
    return order.dashboard_id;
  }

  // Priority 6: Single-dashboard webhook owner for this platform
  const platDashes = ctx.platformWebhooksByDashboard.get(order.platform);
  if (platDashes && platDashes.size === 1) {
    return Array.from(platDashes)[0];
  }

  return null;
}

export function orderBelongsToDashboard(
  order: RoutableOrderLike,
  activeDashboardId: string | null,
  isDefaultDashboard: boolean,
  ctx: OrderRoutingContext,
): boolean {
  if (!activeDashboardId) return true;
  const resolved = resolveOrderDashboardId(order, ctx);
  if (resolved) return resolved === activeDashboardId;

  const platDashes = ctx.platformWebhooksByDashboard.get(order.platform);
  if (platDashes && platDashes.size === 1) {
    return platDashes.has(activeDashboardId);
  }
  if (platDashes && platDashes.size > 1) {
    return isDefaultDashboard;
  }
  const activeDashboardHasAnyWebhook = Array.from(
    ctx.platformWebhooksByDashboard.values(),
  ).some((s) => s.has(activeDashboardId));
  if (!activeDashboardHasAnyWebhook && isDefaultDashboard) return true;
  return isDefaultDashboard;
}
