import assert from "node:assert/strict";
import test from "node:test";
import { evaluateDiagnosticReport } from "@/lib/diagnostico/engine";
import {
  decodeAndParseUtms,
  safeRatio,
  wilsonInterval95,
} from "@/lib/diagnostico/math";
import {
  computeProductEconomics,
  DEFAULT_FINANCIAL_PROFILE,
  REFERENCE_TEMPLATES,
} from "@/lib/diagnostico/profiles";
import type {
  DiagnosticEvaluationInput,
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  HotmartChannelHealthSummary,
} from "@/lib/diagnostico/types";
import { resolveHotmartBasicCandidates } from "@/lib/webhooks/hotmart-sync";
import {
  parseTrackingString,
  pickBestTrackingString,
} from "@/lib/tracking/sck";
import { auditMetaAdNode } from "@/lib/tracking/meta-ad-utm-audit";
import { normalizePayload } from "@/lib/webhooks/normalize";

const HEALTHY_HOTMART: HotmartChannelHealthSummary = {
  api: {
    status: "connected",
    message: "API oficial conectada.",
  },
  webhook: {
    configured: true,
    status: "healthy",
    message: "Webhooks ativos.",
    lastEventAt: "2026-12-14T12:00:00Z",
  },
};

function makeMetaRow(overrides: Partial<DiagnosticRawMetaRow> = {}): DiagnosticRawMetaRow {
  return {
    adAccountId: "acc-1",
    adAccountName: "Conta Principal",
    currency: "BRL",
    date: "2026-12-14",
    campaignId: "1202100001",
    campaignName: "Campanha Principal",
    adsetId: "1202100002",
    adsetName: "Conjunto Aberto",
    adId: "1202100003",
    adName: "AD-01 Video Dor",
    status: "ACTIVE",
    effectiveStatus: "ACTIVE",
    pausedAt: null,
    budget: 100,
    budgetType: "ABO",
    creativeFormat: "video",
    thumbnailUrl: null,
    videoDurationSec: 30,
    spend: 50,
    impressions: 2000,
    reach: 1600,
    totalClicks: 60,
    linkClicks: 40,
    outboundClicks: 35,
    landingPageViews: 30,
    addToCart: 4,
    initiateCheckout: 4,
    metaPurchases: 1,
    metaPurchaseValue: 47,
    videoPlays: 1800,
    video3sViews: 600,
    thruplays: 180,
    videoAvgTimeSec: 6.4,
    videoP25: 350,
    videoP50: 210,
    videoP75: 130,
    videoP95: 80,
    videoP100: 60,
    ...overrides,
  };
}

function makeOrder(overrides: Partial<DiagnosticRawOrder> = {}): DiagnosticRawOrder {
  return {
    id: "ord-1",
    platform: "hotmart",
    externalOrderId: "HP10001",
    productName: "Produto Teste",
    status: "approved",
    paymentMethod: "credit_card",
    grossAmount: 47,
    netAmount: 41.2,
    refundedAmount: 0,
    itemRole: "main",
    utmSource: "FB",
    utmCampaign: "Campanha Principal|1202100001",
    utmMedium: "Conjunto Aberto|1202100002",
    utmContent: "AD-01 Video Dor|1202100003",
    utmTerm: "rrbfy_feed",
    sck: "FB|Campanha Principal|1202100001|Conjunto Aberto|1202100002|AD-01 Video Dor|1202100003|rrbfy_feed",
    xcod: null,
    createdAt: "2026-12-14T14:00:00-03:00",
    ...overrides,
  };
}

function makeInput(
  overrides: Partial<DiagnosticEvaluationInput> = {},
): DiagnosticEvaluationInput {
  return {
    since: "2026-12-14",
    until: "2026-12-14",
    preset: "last_7_delivery_days",
    dashboardId: "dash-1",
    dashboardName: "Dashboard Teste",
    attributionView: "exact_utm",
    profile: {
      ...DEFAULT_FINANCIAL_PROFILE,
      netRevenuePerOrder: 41.2,
      targetMarginPct: 20,
      adTestLimit: 50,
      campaignTestLimit: 120,
    },
    metaRows: [makeMetaRow()],
    orders: [],
    telemetryEvents: [],
    experiments: [],
    hotmartHealth: HEALTHY_HOTMART,
    accountDeduplicatedReach: null,
    metaLastSyncAt: "2026-12-14T15:00:00Z",
    activeAdAccountsCount: 1,
    ...overrides,
  };
}

test("Cenário 1: Amostra pequena (120 imp, R$ 8, 0 vendas) aciona Regra F sem recomendar pausa", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: [
        makeMetaRow({
          spend: 8,
          impressions: 120,
          reach: 110,
          linkClicks: 3,
          outboundClicks: 2,
          landingPageViews: 2,
          initiateCheckout: 0,
          video3sViews: 30,
          thruplays: 8,
        }),
      ],
      orders: [],
    }),
  );

  const ad = report.hierarchy[0].children[0].children[0];
  assert.equal(ad.ruleTriggered, "F");
  assert.equal(ad.recommendPause, false);
  assert.equal(ad.sampleSufficientForDecision, false);
  assert.equal(report.dataQuality.overallTrustLabel, "amostra_insuficiente");
});

test("Cenário 2: Gasto >= teto de teste por anúncio (R$ 60 >= R$ 50) com 0 vendas aciona Regra B consultiva", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: [
        makeMetaRow({
          spend: 60,
          impressions: 2500,
          linkClicks: 45,
          outboundClicks: 40,
          landingPageViews: 34,
          initiateCheckout: 2,
        }),
      ],
      orders: [],
    }),
  );

  const ad = report.hierarchy[0].children[0].children[0];
  assert.equal(ad.ruleTriggered, "B");
  assert.equal(ad.recommendPause, true);
  assert.ok(ad.pauseReason && ad.pauseReason.includes("60.00"));
});

test("Cenário 3: CTR saudável (2,5%) mas Connect Rate crítico (42%) identifica gargalo Regra D de carregamento", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        netRevenuePerOrder: 41.2,
        adTestLimit: 120,
      },
      metaRows: [
        makeMetaRow({
          spend: 45,
          impressions: 8000,
          linkClicks: 210,
          outboundClicks: 200,
          landingPageViews: 84, // 84 / 200 = 42.0%
          initiateCheckout: 8,
          video3sViews: 2800,
          thruplays: 700,
        }),
      ],
      orders: [makeOrder()],
    }),
  );

  assert.equal(report.summary.connectRate, 42);
  const stage4 = report.stages.find((s) => s.id === "carregamento_pagina");
  assert.equal(stage4?.status, "critical");
  const ad = report.hierarchy[0].children[0].children[0];
  assert.equal(ad.ruleTriggered, "D");
});

test("Cenário 4: Vídeo com Hook Rate baixo (14%) vs Imagem estática (Hook/Hold estritamente N/A)", () => {
  const videoReport = evaluateDiagnosticReport(
    makeInput({
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        netRevenuePerOrder: 41.2,
        adTestLimit: 120,
      },
      metaRows: [
        makeMetaRow({
          spend: 40,
          impressions: 2000,
          video3sViews: 280, // 14%
          thruplays: 25,
          linkClicks: 18,
          outboundClicks: 16,
          creativeFormat: "video",
        }),
      ],
    }),
  );

  assert.equal(videoReport.summary.hookRate, 14);
  const stage2Video = videoReport.stages.find((s) => s.id === "retencao_gancho");
  assert.equal(stage2Video?.status, "critical");

  const imageReport = evaluateDiagnosticReport(
    makeInput({
      metaRows: [
        makeMetaRow({
          creativeFormat: "image",
          videoPlays: null,
          video3sViews: null,
          thruplays: null,
          videoAvgTimeSec: null,
          videoP25: null,
          videoP50: null,
          videoP75: null,
          videoP95: null,
          videoP100: null,
        }),
      ],
    }),
  );

  assert.equal(imageReport.summary.creativeFormat, "image");
  assert.equal(imageReport.summary.hookRate, null);
  assert.equal(imageReport.summary.holdRate, null);
  const stage2Img = imageReport.stages.find((s) => s.id === "retencao_gancho");
  assert.equal(stage2Img?.status, "na");
  assert.equal(stage2Img?.primaryMetricValue, "N/A");
});

test("Cenário 5: Boa chegada na página (250 LPV) mas baixo LPV -> IC (2,4%) aciona Regra D na oferta/página", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        netRevenuePerOrder: 41.2,
        adTestLimit: 150,
      },
      metaRows: [
        makeMetaRow({
          spend: 80,
          impressions: 12000,
          linkClicks: 300,
          outboundClicks: 280,
          landingPageViews: 250,
          initiateCheckout: 6, // 2.4%
          video3sViews: 3600,
          thruplays: 800,
        }),
      ],
      orders: [makeOrder()],
    }),
  );

  assert.equal(report.summary.icFromLpvRate, 2.4);
  const stage7 = report.stages.find((s) => s.id === "intencao_checkout");
  assert.equal(stage7?.status, "critical");
  const ad = report.hierarchy[0].children[0].children[0];
  assert.equal(ad.ruleTriggered, "D");
});

test("Cenário 6: Bom IC (30) mas baixa aprovação (10%) + Pix pendentes separados (não entram no ROAS)", () => {
  const pendingPix: DiagnosticRawOrder[] = Array.from({ length: 8 }).map((_, i) =>
    makeOrder({
      id: `pix-${i}`,
      externalOrderId: `HPPIX-${i}`,
      status: "pending",
      paymentMethod: "pix",
      grossAmount: 47.5,
      netAmount: 47.5,
    }),
  );
  const approvedOrders: DiagnosticRawOrder[] = Array.from({ length: 3 }).map((_, i) =>
    makeOrder({
      id: `app-${i}`,
      externalOrderId: `HPAPP-${i}`,
      status: "approved",
      grossAmount: 47,
      netAmount: 41,
    }),
  );

  const report = evaluateDiagnosticReport(
    makeInput({
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        netRevenuePerOrder: 41,
        adTestLimit: 200,
      },
      metaRows: [
        makeMetaRow({
          spend: 120,
          impressions: 9000,
          linkClicks: 220,
          outboundClicks: 200,
          landingPageViews: 170,
          initiateCheckout: 30,
          video3sViews: 2700,
          thruplays: 600,
        }),
      ],
      orders: [...approvedOrders, ...pendingPix],
    }),
  );

  assert.equal(report.summary.exactCheckoutsApproved, 3);
  assert.equal(report.summary.exactIcToPurchaseRate, 10);
  assert.equal(report.summary.exactPendingPixCount, 8);
  assert.equal(report.summary.exactPendingPixValue, 380);
  // ROAS só considera os 3 pedidos aprovados (3 * 41 = 123 / 120 = 1.03x), jamais os R$ 380 de Pix
  assert.equal(report.summary.exactNetRevenue, 123);
  assert.equal(report.summary.exactRoas, 1.03);
  const ad = report.hierarchy[0].children[0].children[0];
  assert.equal(ad.ruleTriggered, "E");
});

test("Cenário 7: Consolidação de Order Bump no mesmo checkout raiz sem duplicar CPA", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: [makeMetaRow({ spend: 30 })],
      orders: [
        makeOrder({
          id: "main-1",
          externalOrderId: "HP123456",
          itemRole: "main",
          grossAmount: 47,
          netAmount: 41,
        }),
        makeOrder({
          id: "bump-1",
          externalOrderId: "HP123456C2",
          productName: "Checklist Extra",
          itemRole: "bump",
          grossAmount: 19.9,
          netAmount: 17.5,
        }),
      ],
    }),
  );

  assert.equal(report.summary.exactCheckoutsApproved, 1);
  assert.equal(report.summary.exactItemsSold, 2);
  assert.equal(report.summary.exactBumpCheckouts, 1);
  assert.equal(report.summary.exactBumpRate, 100);
  assert.equal(report.summary.exactNetRevenue, 58.5);
  assert.equal(report.summary.exactCpa, 30); // 1 checkout único, não R$ 15
  assert.equal(report.summary.exactAov, 58.5);
});

test("Cenário 8: Deduplicação idempotente (webhook + API) e tratamento de reembolso/chargeback", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: [makeMetaRow({ spend: 80 })],
      orders: [
        // Mesmo HP999 vindo pendente via webhook e aprovado via API -> conta 1 vez aprovado
        makeOrder({
          id: "wh-1",
          externalOrderId: "HP999",
          status: "pending",
          grossAmount: 47,
          netAmount: 41,
        }),
        makeOrder({
          id: "api-1",
          externalOrderId: "HP999",
          status: "approved",
          grossAmount: 47,
          netAmount: 41,
        }),
        // Pedido reembolsado integralmente -> não entra na receita aprovada
        makeOrder({
          id: "ref-1",
          externalOrderId: "HP888",
          status: "refunded",
          grossAmount: 47,
          netAmount: 41,
          refundedAmount: 47,
        }),
        // Pedido com reembolso parcial -> mantém apenas fração líquida restante
        makeOrder({
          id: "part-1",
          externalOrderId: "HP777",
          status: "approved",
          grossAmount: 100,
          netAmount: 80,
          refundedAmount: 25,
        }),
      ],
    }),
  );

  assert.equal(report.summary.exactCheckoutsApproved, 2); // HP999 e HP777
  assert.equal(report.summary.exactRefundsCount, 1); // HP888
  // 41 + 80 * (75/100) = 41 + 60 = 101
  assert.equal(report.summary.exactNetRevenue, 101);
});

test("Cenário 9: Decodificação UTM com caracteres especiais, URI-encoding (%7C/%20) e pipes do Meta", () => {
  const parsed = decodeAndParseUtms({
    sck: "FB|Campanha%20Renave%2B2026%7C1202100001|Conjunto%20A%7C1202100002|Video%2001%7C1202100003|src_ok",
  });
  assert.equal(parsed.utmSource, "FB");
  assert.equal(parsed.campaign.name, "Campanha Renave+2026");
  assert.equal(parsed.campaign.id, "1202100001");
  assert.equal(parsed.adset.id, "1202100002");
  assert.equal(parsed.ad.id, "1202100003");
  assert.equal(parsed.utmTerm, "src_ok");

  const report = evaluateDiagnosticReport(
    makeInput({
      orders: [
        makeOrder({
          utmCampaign: null,
          utmMedium: null,
          utmContent: null,
          sck: "FB%7CCampanha%20Principal%7C1202100001%7CConjunto%20Aberto%7C1202100002%7CAD-01%20Video%20Dor%7C1202100003%7Crrbfy_feed",
        }),
      ],
    }),
  );
  assert.equal(report.summary.exactCheckoutsApproved, 1);
  assert.equal(report.hierarchy[0].children[0].children[0].metrics.exactCheckoutsApproved, 1);
});

test("Cenário 10: Outbound null vs zero real, divisão por zero sem NaN/Infinity e não soma de alcance multi-dia", () => {
  assert.equal(safeRatio(10, 0), null);
  assert.equal(safeRatio(0, 100, 100), 0);
  const ci = wilsonInterval95(1, 10);
  assert.ok(ci && ci[0] >= 1 && ci[1] <= 45);

  const missingOutbound = evaluateDiagnosticReport(
    makeInput({
      since: "2026-12-13",
      until: "2026-12-14",
      metaRows: [
        makeMetaRow({ date: "2026-12-13", outboundClicks: null, reach: 1000 }),
        makeMetaRow({ date: "2026-12-14", outboundClicks: null, reach: 1200 }),
      ],
      accountDeduplicatedReach: null,
    }),
  );

  assert.equal(missingOutbound.summary.outboundClicks, null);
  assert.equal(missingOutbound.summary.outboundAvailability, "missing");
  assert.equal(missingOutbound.summary.connectRateUsesLinkFallback, true);
  // Multi-dia sem alcance deduplicado não inventa frequência somada
  assert.equal(missingOutbound.summary.reachDeduplicated, null);
  assert.equal(missingOutbound.summary.frequency, null);
  assert.equal(missingOutbound.summary.reachIsApproxSum, true);

  const realZeroOutbound = evaluateDiagnosticReport(
    makeInput({
      metaRows: [makeMetaRow({ outboundClicks: 0, landingPageViews: 0 })],
    }),
  );
  assert.equal(realZeroOutbound.summary.outboundClicks, 0);
  assert.equal(realZeroOutbound.summary.outboundAvailability, "real_zero");
  assert.equal(realZeroOutbound.summary.ctrOutbound, 0);
  assert.equal(realZeroOutbound.summary.connectRate, null);
});

test("Cenário 11: Guarda Hotmart 401 + vendas comerciais sem UTM protegem contra pausa cega + resolução Basic Hotmart", () => {
  const report401 = evaluateDiagnosticReport(
    makeInput({
      hotmartHealth: {
        api: {
          status: "auth_error",
          httpStatus: 401,
          message: 'Full authentication is required to access this resource',
        },
        webhook: {
          configured: true,
          status: "no_events_yet",
          message: "Sem eventos recentes",
        },
      },
      metaRows: [makeMetaRow({ spend: 95 })], // acima do limite 50, mas API 401
      orders: [
        makeOrder({
          externalOrderId: "HPNOUTM-1",
          utmCampaign: null,
          utmMedium: null,
          utmContent: null,
          sck: null,
          xcod: null,
          netAmount: 42,
        }),
        makeOrder({
          externalOrderId: "HPNOUTM-2",
          utmCampaign: null,
          utmMedium: null,
          utmContent: null,
          sck: null,
          xcod: null,
          netAmount: 42,
        }),
      ],
    }),
  );

  const ad = report401.hierarchy[0].children[0].children[0];
  assert.equal(ad.ruleTriggered, "F");
  assert.equal(ad.recommendPause, false);
  // Visão A e Visão B nunca se misturam:
  assert.equal(report401.summary.exactCheckoutsApproved, 0);
  assert.equal(report401.summary.unattributedCheckoutsApproved, 2);
  assert.equal(report401.summary.commercialCheckoutsApproved, 2);
  assert.equal(report401.summary.commercialNetRevenue, 84);
  assert.equal(report401.dataQuality.overallTrustLabel, "acao_necessaria_integracao");

  // Quando o Webhook está healthy mesmo com API REST em 401 e não há vendas sem UTM ocultas,
  // a Regra B normal funciona e o selo passa para leitura parcial (sem sequestrar todo o painel como erro crítico).
  const reportWebhookHealthyApi401 = evaluateDiagnosticReport(
    makeInput({
      hotmartHealth: {
        api: {
          status: "auth_error",
          httpStatus: 401,
          message: "Full authentication is required to access this resource",
        },
        webhook: {
          configured: true,
          status: "healthy",
          message: "Webhook ativo",
          lastEventAt: "2026-12-14T15:00:00Z",
        },
      },
      metaRows: [makeMetaRow({ spend: 95 })],
      orders: [],
    }),
  );
  const adHealthyWh = reportWebhookHealthyApi401.hierarchy[0].children[0].children[0];
  assert.equal(adHealthyWh.ruleTriggered, "B");
  assert.equal(adHealthyWh.recommendPause, true);
  assert.equal(reportWebhookHealthyApi401.dataQuality.overallTrustLabel, "parcial");
  const stage10 = reportWebhookHealthyApi401.stages.find((s) => s.id === "atribuicao_utm");
  assert.equal(stage10?.status, "warning");

  // Testa resolução de credenciais Basic da Hotmart (inclui "Basic ...", padding ausente, espaços, swapped e hottok)
  const basicFull = Buffer.from("cid-123:csec-456").toString("base64");
  const basicNoPad = basicFull.replace(/=+$/, "");
  const candsFromSecret = resolveHotmartBasicCandidates("other-id", `  Basic   ${basicNoPad} `, null);
  assert.ok(candsFromSecret.some((c) => c.basic === basicFull && c.source === "secret_as_basic"));

  const candsFromId = resolveHotmartBasicCandidates(`Basic ${basicFull}`, "other-sec", null);
  assert.ok(candsFromId.some((c) => c.basic === basicFull && c.source === "id_as_basic"));

  const candsFromHottok = resolveHotmartBasicCandidates("", "", basicFull);
  assert.ok(candsFromHottok.some((c) => c.basic === basicFull && c.source === "hottok_as_basic"));

  const candsSwapped = resolveHotmartBasicCandidates("csec-456", "cid-123", null);
  assert.ok(candsSwapped.some((c) => c.basic === basicFull && c.source === "swapped"));
});

test("Cenário 12: Economia unitária inviável, modo custo parcial e isolamento estrito entre dashboards", () => {
  const unviableEcon = computeProductEconomics(
    {
      ...DEFAULT_FINANCIAL_PROFILE,
      netRevenuePerOrder: 30,
      additionalVariableCost: 35,
      targetMarginPct: 20,
    },
    100,
    0,
    0,
    null,
    30,
  );
  assert.equal(unviableEcon.isUnviable, true);
  assert.equal(unviableEcon.cpaBreakEven, null);
  assert.equal(unviableEcon.cpaTarget, null);

  const partialEcon = computeProductEconomics(
    {
      ...DEFAULT_FINANCIAL_PROFILE,
      netRevenuePerOrder: 40,
      additionalVariableCost: 0,
      mediaCostMultiplier: 1,
      targetMarginPct: 25,
    },
    30,
    80,
    2,
    47,
    40,
  );
  assert.equal(partialEcon.isUnviable, false);
  assert.equal(partialEcon.isPartialCostMode, true);
  assert.equal(partialEcon.cpaBreakEven, 40);
  assert.equal(partialEcon.cpaTarget, 30);
  assert.equal(partialEcon.contributionResult, 50);

  // Templates Renave na Prática & Carro Usado Sem Cilada vêm desativados por padrão e nunca acoplam dashboards
  assert.equal(REFERENCE_TEMPLATES.renave_na_pratica.isReferenceActivated, false);
  assert.equal(REFERENCE_TEMPLATES.carro_usado_sem_cilada.isReferenceActivated, false);
});

test("Cenário 13: parseTrackingString resiste a pipes no nome, utm_term ausente e URI-encoding (%7C)", () => {
  const piped = parseTrackingString(
    "FB|[CBO] | Vistoria|1202100001|01 | Aberto|1202100002|AD_07N|1202100003|Instagram_Reels",
  );
  assert.equal(piped.utmSource, "FB");
  assert.equal(piped.utmCampaign, "[CBO] | Vistoria|1202100001");
  assert.equal(piped.utmMedium, "01 | Aberto|1202100002");
  assert.equal(piped.utmContent, "AD_07N|1202100003");
  assert.equal(piped.utmTerm, "Instagram_Reels");

  const noTerm = parseTrackingString(
    "FB|Camp|1202100001|Adset|1202100002|Ad|1202100003",
  );
  assert.equal(noTerm.utmSource, "FB");
  assert.equal(noTerm.utmCampaign, "Camp|1202100001");
  assert.equal(noTerm.utmMedium, "Adset|1202100002");
  assert.equal(noTerm.utmContent, "Ad|1202100003");
  assert.equal(noTerm.utmTerm, null);

  const encoded = parseTrackingString(
    "FB%7CCamp%7C1202100001%7CAdset%7C1202100002%7CAd%7C1202100003%7CReels",
  );
  assert.equal(encoded.utmSource, "FB");
  assert.equal(encoded.utmCampaign, "Camp|1202100001");
  assert.equal(encoded.utmMedium, "Adset|1202100002");
  assert.equal(encoded.utmContent, "Ad|1202100003");
  assert.equal(encoded.utmTerm, "Reels");
});

test("Cenário 14: pickBestTrackingString e normalizePayload priorizam xcod completo sobre sck truncado", () => {
  const truncatedSck = "FB|CampanhaMuitoLongaDeVistori";
  const fullXcod =
    "FB|CampanhaMuitoLongaDeVistoria|1202100001|Conjunto Aberto|1202100002|AD_07N_VIDEO_V1|1202100003|Instagram_Feed";

  assert.equal(pickBestTrackingString(truncatedSck, fullXcod), fullXcod);

  const normalized = normalizePayload("hotmart", {
    event: "PURCHASE_APPROVED",
    data: {
      product: { name: "Carro Usado Sem Cilada" },
      purchase: {
        transaction: "HP987654321",
        status: "APPROVED",
        price: { value: 29.9 },
        payment: { type: "PIX" },
        origin: {
          sck: truncatedSck,
          xcod: fullXcod,
        },
      },
    },
  });

  assert.ok(normalized);
  assert.equal(normalized.utmSource, "FB");
  assert.equal(normalized.utmCampaign, "CampanhaMuitoLongaDeVistoria|1202100001");
  assert.equal(normalized.utmMedium, "Conjunto Aberto|1202100002");
  assert.equal(normalized.utmContent, "AD_07N_VIDEO_V1|1202100003");
  assert.equal(normalized.utmTerm, "Instagram_Feed");
});

test("Cenário 15: auditMetaAdNode detecta url_tags vazio, '?' inicial quebrando UTM e configuração válida", () => {
  const emptyTags = auditMetaAdNode(
    {
      id: "ad-empty",
      name: "AD_07N_VIDEO_V1",
      effective_status: "ACTIVE",
      campaign: { id: "c1", name: "Campanha Teste" },
      creative: {
        url_tags: "",
        object_story_spec: {
          video_data: {
            call_to_action: {
              value: { link: "https://carrousadosemcilada.vercel.app/" },
            },
          },
        },
      },
    },
    true,
  );
  assert.equal(emptyTags.status, "error");
  assert.equal(emptyTags.hasAllRequiredUtms, false);
  assert.deepEqual(emptyTags.missingParams, [
    "utm_source",
    "utm_campaign",
    "utm_medium",
    "utm_content",
  ]);

  const leadingQuestion = auditMetaAdNode(
    {
      id: "ad-q",
      name: "AD_02N_VIDEO_V1",
      effective_status: "ACTIVE",
      creative: {
        url_tags:
          "?utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}",
        object_story_spec: {
          video_data: {
            call_to_action: {
              value: { link: "https://carrousadosemcilada.vercel.app/" },
            },
          },
        },
      },
    },
    true,
  );
  assert.equal(leadingQuestion.status, "error");
  assert.equal(leadingQuestion.hasLeadingQuestionMarkInTags, true);

  const validAd = auditMetaAdNode(
    {
      id: "ad-ok",
      name: "AD_09N_VIDEO_V1",
      effective_status: "ACTIVE",
      creative: {
        url_tags:
          "utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}",
        object_story_spec: {
          video_data: {
            call_to_action: {
              value: { link: "https://carrousadosemcilada.vercel.app/" },
            },
          },
        },
      },
    },
    true,
  );
  assert.equal(validAd.status, "ok");
  assert.equal(validAd.hasAllRequiredUtms, true);
  assert.equal(validAd.hasDynamicIdMacros, true);
  assert.equal(validAd.destinationHost, "carrousadosemcilada.vercel.app");
});


test("Perfil da oferta considera exclusivamente a campanha selecionada após atribuição", () => {
  const report = evaluateDiagnosticReport(makeInput({
    profile: { ...DEFAULT_FINANCIAL_PROFILE, productKey: "campaign:1202100001" },
    selectedCampaignId: "1202100001",
    metaRows: [
      makeMetaRow({spend: 10}),
      makeMetaRow({campaignId:"1202100991",adsetId:"1202100992",adId:"1202100993",spend:90}),
    ],
    orders:[makeOrder(),makeOrder({ id:"ord-2", externalOrderId:"HP10002", utmCampaign:"Outra|1202100991", utmMedium:"Outro|1202100992", utmContent:"Outro|1202100993", sck:"FB|Outra|1202100991|Outro|1202100992|Outro|1202100993|rrbfy_feed" })],
  }));
  assert.equal(report.summary.spend,10);
  assert.equal(report.summary.exactCheckoutsApproved,1);
  assert.equal(report.summary.exactNetRevenue,41.2);
});
