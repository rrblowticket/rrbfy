import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  loadOrderRoutingContext,
  orderBelongsToDashboard,
  type RoutableOrderLike,
} from "@/lib/data/order-routing";
import {
  extractTestShortId,
  parseTrackingString,
  pickBestTrackingString,
} from "@/lib/tracking/sck";
import {
  auditMetaAdNode,
  type AdUtmAuditItem,
  type MetaAdGraphCreativeNode,
} from "@/lib/tracking/meta-ad-utm-audit";
import { resolveEffectiveMetaAdStatus } from "@/lib/meta/ad-status";
import {
  isSyntheticWebhookSmokeTestOrder,
  purgeSyntheticSmokeTestOrders,
  repairHotmartOrdersForUser,
  rootCheckoutKey,
} from "@/lib/webhooks/normalize";

const GRAPH_VERSION = "v21.0";

type RawOrderRow = RoutableOrderLike & {
  id: string;
  external_order_id: string | null;
  status: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_content: string | null;
  created_at: string;
};

type WebhookConfigRow = {
  id: string;
  platform: string;
  status: string;
  dashboard_id?: string | null;
};

type OrderSummary = {
  totalDashboardOrders: number;
  syntheticTestOrdersCount: number;
  realOrdersCount: number;
  realWithFullUtmsCount: number;
  realMissingUtmsCount: number;
  emptyOriginFromHotmartCount: number;
};

function hasEmptyHotmartOrigin(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const body = payload as Record<string, unknown>;
  const data = (body.data ?? {}) as Record<string, unknown>;
  const purchase = (data.purchase ?? {}) as Record<string, unknown>;
  const origin = {
    ...((data.origin ?? {}) as Record<string, unknown>),
    ...((purchase.origin ?? {}) as Record<string, unknown>),
  };
  const tracking = {
    ...((data.tracking ?? {}) as Record<string, unknown>),
    ...((purchase.tracking ?? {}) as Record<string, unknown>),
  };
  const candidates = [
    origin.sck,
    origin.xcod,
    origin.src,
    origin.utm_source,
    origin.utm_campaign,
    origin.utm_medium,
    origin.utm_content,
    tracking.source_sck,
    tracking.external_code,
    tracking.source,
    tracking.utm_source,
    tracking.utm_campaign,
  ];
  return candidates.every((v) => typeof v !== "string" || !v.trim());
}

function getHotmartTransactionFromEvent(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const data = (body.data ?? {}) as Record<string, unknown>;
  const purchase = (data.purchase ?? {}) as Record<string, unknown>;
  const tx = purchase.transaction ?? body.id;
  return typeof tx === "string" && tx.trim() ? tx.trim().toUpperCase() : null;
}

/**
 * Diagnoses UTMs and tracking readiness for a selected Meta ad account.
 * Combines live Meta Graph API ad creative/url_tags inspection with dashboard-scoped sales orders.
 * Never mutates Meta Ads and never exposes access_token or buyer PII.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    ad_account_id?: string;
    dashboard_id?: string;
  };
  const accountId = body.ad_account_id;
  if (!accountId) {
    return NextResponse.json(
      { ok: false, error: "Selecione uma conta de anúncios para diagnosticar." },
      { status: 400 },
    );
  }

  await repairHotmartOrdersForUser(supabase, user.id).catch(() => 0);

  const fetchAccount = async (withDash: boolean) =>
    supabase
      .from("ad_accounts")
      .select(withDash ? "id,account_id,name,access_token,dashboard_id" : "id,account_id,name,access_token")
      .eq("id", accountId)
      .eq("user_id", user.id)
      .maybeSingle();

  const fetchOrders = (withDash: boolean) =>
    supabase
      .from("sales_orders")
      .select(
        withDash
          ? "id,external_order_id,platform,product_name,status,utm_source,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod,created_at,dashboard_id"
          : "id,external_order_id,platform,product_name,status,utm_source,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod,created_at",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(150);

  const fetchWebhooks = (withDash: boolean) =>
    supabase
      .from("webhooks_config")
      .select(withDash ? "id,platform,status,dashboard_id" : "id,platform,status")
      .eq("user_id", user.id)
      .eq("status", "active");

  const [
    initialAccRes,
    metricsRes,
    initialOrdRes,
    initialWhRes,
    eventsRes,
    dashRes,
  ] = await Promise.all([
    fetchAccount(true),
    supabase
      .from("meta_metrics")
      .select("ad_id,ad_name,campaign_name,adset_name,impressions,spend,link_clicks")
      .eq("ad_account_id", accountId)
      .limit(250),
    fetchOrders(true),
    fetchWebhooks(true),
    supabase
      .from("webhook_events")
      .select("payload,created_at")
      .eq("user_id", user.id)
      .eq("platform", "hotmart")
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("dashboards")
      .select("id,is_default")
      .eq("user_id", user.id),
  ]);

  type AccRow = {
    id: string;
    account_id: string | null;
    name: string | null;
    access_token: string | null;
    dashboard_id?: string | null;
  };
  let accRow = (initialAccRes.data ?? null) as unknown as AccRow | null;
  if (initialAccRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchAccount(false);
    accRow = (fb.data ?? null) as unknown as AccRow | null;
  }

  let orderRows = (initialOrdRes.data ?? []) as unknown as RawOrderRow[];
  if (initialOrdRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchOrders(false);
    orderRows = (fb.data ?? []) as unknown as RawOrderRow[];
  }

  if (orderRows.some((o) => isSyntheticWebhookSmokeTestOrder(o))) {
    await purgeSyntheticSmokeTestOrders(supabase, user.id).catch(() => 0);
    orderRows = orderRows.filter((o) => !isSyntheticWebhookSmokeTestOrder(o));
  }

  let whRows = (initialWhRes.data ?? []) as unknown as WebhookConfigRow[];
  if (initialWhRes.error?.message.includes("dashboard_id")) {
    const fb = await fetchWebhooks(false);
    whRows = (fb.data ?? []) as unknown as WebhookConfigRow[];
  }

  const targetDashboardId = body.dashboard_id ?? accRow?.dashboard_id ?? null;
  const dashList = (dashRes.data ?? []) as { id: string; is_default: boolean }[];
  const isDefaultDashboard = targetDashboardId
    ? Boolean(dashList.find((d) => d.id === targetDashboardId)?.is_default)
    : false;

  const routingCtx = await loadOrderRoutingContext(supabase, user.id, orderRows);
  const scopedOrders = targetDashboardId
    ? orderRows.filter((o) =>
        orderBelongsToDashboard(o, targetDashboardId, isDefaultDashboard, routingCtx),
      )
    : orderRows;

  const emptyOriginTxSet = new Set<string>();
  for (const ev of eventsRes.data ?? []) {
    const tx = getHotmartTransactionFromEvent(ev.payload);
    if (tx && hasEmptyHotmartOrigin(ev.payload)) {
      emptyOriginTxSet.add(tx);
    }
  }

  const checkoutGroups = new Map<string, RawOrderRow[]>();
  for (const o of scopedOrders) {
    const ck = rootCheckoutKey(o.platform, o.external_order_id ?? o.id);
    const list = checkoutGroups.get(ck) ?? [];
    list.push(o);
    checkoutGroups.set(ck, list);
  }

  let syntheticTestCheckoutsCount = 0;
  let realCheckoutsCount = 0;
  let realWithFullUtmsCount = 0;
  let realMissingUtmsCount = 0;
  let emptyOriginFromHotmartCount = 0;

  for (const group of checkoutGroups.values()) {
    const isSynthetic = group.some(
      (o) =>
        Boolean(extractTestShortId(o.utm_term, o.sck, o.xcod)) ||
        [o.utm_campaign, o.sck, o.xcod].some((v) =>
          (v ?? "").includes("CampanhaTesteUtms"),
        ),
    );
    if (isSynthetic) {
      syntheticTestCheckoutsCount += 1;
      continue;
    }

    realCheckoutsCount += 1;
    const hasFullUtms = group.some((o) => {
      const parsed = parseTrackingString(pickBestTrackingString(o.xcod, o.sck));
      const utmSource = o.utm_source || parsed.utmSource;
      const utmCampaign = o.utm_campaign || parsed.utmCampaign;
      const utmMedium = o.utm_medium || parsed.utmMedium;
      const utmContent = o.utm_content || parsed.utmContent;
      return Boolean(utmSource && utmCampaign && utmMedium && utmContent);
    });

    if (hasFullUtms) {
      realWithFullUtmsCount += 1;
    } else {
      realMissingUtmsCount += 1;
      const allEmpty = group.some((o) => {
        const extKey = (o.external_order_id ?? "").trim().toUpperCase();
        return Boolean(extKey && emptyOriginTxSet.has(extKey));
      });
      if (allEmpty) {
        emptyOriginFromHotmartCount += 1;
      }
    }
  }

  const realOrders = { length: realCheckoutsCount };
  const syntheticTestOrders = { length: syntheticTestCheckoutsCount };

  const orderSummary: OrderSummary = {
    totalDashboardOrders: checkoutGroups.size,
    syntheticTestOrdersCount: syntheticTestCheckoutsCount,
    realOrdersCount: realCheckoutsCount,
    realWithFullUtmsCount,
    realMissingUtmsCount,
    emptyOriginFromHotmartCount,
  };

  const metricList = metricsRes.data ?? [];
  const deliveredAdIds = new Set<string>();
  for (const m of metricList) {
    if (
      m.ad_id &&
      (Number(m.impressions || 0) > 0 ||
        Number(m.spend || 0) > 0 ||
        Number(m.link_clicks || 0) > 0)
    ) {
      deliveredAdIds.add(String(m.ad_id));
    }
  }

  // Read-only live Meta Graph API inspection of ad url_tags & destination links
  let adAudits: AdUtmAuditItem[] = [];
  let graphAdsSucceeded = false;
  let metaLiveWarning: string | null = null;

  if (accRow?.access_token && accRow?.account_id) {
    const cleanAccId = accRow.account_id.trim().replace(/^act_/, "");
    if (cleanAccId) {
      try {
        const graphUrl = new URL(
          `https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanAccId}/ads`,
        );
        graphUrl.searchParams.set(
          "fields",
          "id,name,effective_status,status,campaign{id,name,effective_status},adset{id,name,effective_status},creative{id,name,url_tags,object_story_spec,asset_feed_spec}",
        );
        graphUrl.searchParams.set("limit", "200");
        graphUrl.searchParams.set("access_token", accRow.access_token);

        const graphRes = await fetch(graphUrl.toString(), {
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (graphRes.ok) {
          const graphJson = (await graphRes.json()) as {
            data?: MetaAdGraphCreativeNode[];
            error?: { message?: string };
          };
          if (Array.isArray(graphJson.data) && !graphJson.error) {
            graphAdsSucceeded = true;
            const relevantAds = graphJson.data.filter((ad) => {
              const st = resolveEffectiveMetaAdStatus({
                adEffectiveStatus: ad.effective_status,
                adStatus: ad.status,
                adsetEffectiveStatus: ad.adset?.effective_status,
                campaignEffectiveStatus: ad.campaign?.effective_status,
              });
              return st === "ACTIVE" || deliveredAdIds.has(String(ad.id));
            });
            const sourceAds =
              relevantAds.length > 0 ? relevantAds : graphJson.data.slice(0, 30);

            const rankStatus = (s: AdUtmAuditItem["status"]) =>
              s === "error" ? 0 : s === "warning" ? 1 : 2;
            adAudits = sourceAds
              .map((ad) => auditMetaAdNode(ad, deliveredAdIds.has(String(ad.id))))
              .sort((a, b) => {
                const diff = rankStatus(a.status) - rankStatus(b.status);
                if (diff !== 0) return diff;
                if (a.effectiveStatus === "ACTIVE" && b.effectiveStatus !== "ACTIVE") return -1;
                if (b.effectiveStatus === "ACTIVE" && a.effectiveStatus !== "ACTIVE") return 1;
                if (a.hadDelivery !== b.hadDelivery) return a.hadDelivery ? -1 : 1;
                return a.adName.localeCompare(b.adName);
              })
              .slice(0, 50);
          } else {
            metaLiveWarning =
              "Não foi possível consultar os criativos na Meta API (token expirado ou sem permissão ads_read).";
          }
        } else {
          metaLiveWarning =
            "A Meta API recusou a leitura dos criativos neste momento; tente reconectar a conta Meta se persistir.";
        }
      } catch {
        metaLiveWarning =
          "Tempo esgotado ao consultar os anúncios ao vivo na Meta Graph API.";
      }
    }
  } else {
    metaLiveWarning =
      "Token de acesso Meta não encontrado nesta conta para inspecionar Parâmetros de URL ao vivo.";
  }

  const issues: string[] = [];

  if (metricList.length === 0 && adAudits.length === 0) {
    issues.push(
      "Nenhum anúncio sincronizado ainda nesta conta (clique em Atualizar na aba Meta ou importe um CSV).",
    );
  }

  if (whRows.length === 0) {
    issues.push("Nenhum webhook ativo cadastrado para receber vendas.");
  }

  const activeAds = adAudits.filter((a) => a.effectiveStatus === "ACTIVE");
  const activeErrorAds = activeAds.filter((a) => a.status === "error");
  const activeOkAds = activeAds.filter((a) => a.status === "ok");
  const deliveredErrorAds = adAudits.filter((a) => a.status === "error" && a.hadDelivery);
  const anyErrorAds = adAudits.filter((a) => a.status === "error");
  const warningAds = adAudits.filter((a) => a.status === "warning");

  if (graphAdsSucceeded) {
    if (activeErrorAds.length > 0) {
      const names = activeErrorAds
        .slice(0, 5)
        .map((a) => a.adName)
        .join(", ");
      const extra = activeErrorAds.length > 5 ? ` (+${activeErrorAds.length - 5})` : "";
      issues.push(
        `${activeErrorAds.length} anúncio(s) ATIVO(S) na Meta estão com Parâmetros de URL ausentes ou incorretos: ${names}${extra}.`,
      );
    } else if (deliveredErrorAds.length > 0) {
      const names = deliveredErrorAds
        .slice(0, 5)
        .map((a) => a.adName)
        .join(", ");
      const extra = deliveredErrorAds.length > 5 ? ` (+${deliveredErrorAds.length - 5})` : "";
      issues.push(
        `${deliveredErrorAds.length} anúncio(s) com entrega recente estão com Parâmetros de URL ausentes ou incorretos: ${names}${extra}.`,
      );
    } else if (activeAds.length === 0 && anyErrorAds.length > 0) {
      issues.push(
        `Nenhum anúncio ATIVO no momento nesta conta Meta (${anyErrorAds.length} anúncio(s) antigo(s)/pausado(s) sem UTMs não bloqueiam sua estrutura — ao publicar a campanha deste dashboard, cole os Parâmetros de URL da etapa 6).`,
      );
    }

    if (warningAds.length > 0) {
      issues.push(
        `${warningAds.length} anúncio(s) possuem alerta de destino ou macros (veja os detalhes abaixo).`,
      );
    }
  } else if (metaLiveWarning) {
    issues.push(metaLiveWarning);
  }

  if (scopedOrders.length === 0) {
    issues.push(
      "Nenhuma venda recebida ainda neste dashboard para validar utm_source, utm_campaign, utm_medium e utm_content.",
    );
  } else if (realMissingUtmsCount > 0) {
    if (emptyOriginFromHotmartCount > 0) {
      issues.push(
        `${realMissingUtmsCount} pedido(s) real(is) deste dashboard chegaram sem UTMs completas (${emptyOriginFromHotmartCount} vieram da Hotmart com purchase.origin vazio — compra direta/manual fora do anúncio, clique antes da configuração das UTMs, troca de navegador ou bloqueador).`,
      );
    } else {
      issues.push(
        `${realMissingUtmsCount} pedido(s) real(is) deste dashboard chegaram sem todos os parâmetros obrigatórios (utm_source, utm_campaign, utm_medium, utm_content).`,
      );
    }
  }

  const noAdsOrWebhook =
    (metricList.length === 0 && adAudits.length === 0) || whRows.length === 0;
  const hasBlockingLiveAdError =
    graphAdsSucceeded &&
    (activeErrorAds.length > 0 ||
      (activeOkAds.length === 0 && deliveredErrorAds.length > 0));

  const adsCleanWhenInspected =
    graphAdsSucceeded &&
    adAudits.length > 0 &&
    anyErrorAds.length === 0 &&
    warningAds.length === 0;

  let status: "approved" | "warning" | "incorrect";
  if (noAdsOrWebhook || hasBlockingLiveAdError) {
    status = "incorrect";
  } else if (
    adsCleanWhenInspected &&
    realMissingUtmsCount === 0 &&
    (realOrders.length > 0 || syntheticTestOrders.length > 0)
  ) {
    status = "approved";
  } else {
    status = "warning";
  }

  if (body.dashboard_id) {
    await supabase
      .from("dashboards")
      .update({ diagnostic_status: status })
      .eq("id", body.dashboard_id)
      .eq("user_id", user.id);
  }

  return NextResponse.json({
    ok: true,
    status,
    issues,
    checkedAds: adAudits.length > 0 ? adAudits.length : metricList.length,
    checkedOrders: scopedOrders.length,
    adAudits,
    orderSummary,
    metaLiveChecked: graphAdsSucceeded,
  });
}
