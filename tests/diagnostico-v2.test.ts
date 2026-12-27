import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { evaluateDiagnosticReport } from "@/lib/diagnostico/engine";
import { computeRequiredConversionPct } from "@/lib/diagnostico/v2";
import {
  DEFAULT_FINANCIAL_PROFILE,
  REFERENCE_TEMPLATES,
} from "@/lib/diagnostico/profiles";
import { resolveDiagnosticoFilters } from "@/lib/data/diagnostico-filters";
import {
  parseImportedMetaStatus,
  resolveAdStatusFromCatalog,
  resolveEffectiveMetaAdStatus,
  type LiveMetaAccountAdsCatalog,
} from "@/lib/meta/ad-status";
import type {
  DiagnosticEvaluationInput,
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  DiagnosticTestRound,
  HotmartChannelHealthSummary,
} from "@/lib/diagnostico/types";

const HEALTHY_HOTMART: HotmartChannelHealthSummary = {
  api: {
    status: "connected",
    message: "API oficial conectada.",
  },
  webhook: {
    configured: true,
    status: "healthy",
    message: "Webhooks ativos.",
    lastEventAt: "2026-12-17T12:00:00Z",
  },
};

const BROKEN_HOTMART: HotmartChannelHealthSummary = {
  api: {
    status: "auth_error",
    httpStatus: 401,
    message: "Full authentication is required to access this resource",
  },
  webhook: {
    configured: false,
    status: "missing",
    message: "Webhook ausente",
  },
};

function makeMetaRow(overrides: Partial<DiagnosticRawMetaRow> = {}): DiagnosticRawMetaRow {
  return {
    organizationId: "org-1",
    adAccountId: "acc-1",
    adAccountName: "Conta Principal",
    currency: "BRL",
    date: "2026-12-17",
    campaignId: "camp-1",
    campaignName: "Campanha Teste",
    adsetId: "adset-1",
    adsetName: "Conjunto Aberto",
    adId: "ad-1",
    adName: "CT01_VIDEO_01",
    status: "ACTIVE",
    effectiveStatus: "ACTIVE",
    pausedAt: null,
    budget: 18,
    budgetType: "ABO",
    creativeFormat: "video",
    thumbnailUrl: null,
    videoDurationSec: 30,
    spend: 0,
    impressions: 0,
    reach: 0,
    totalClicks: null,
    linkClicks: 0,
    outboundClicks: null,
    landingPageViews: 0,
    addToCart: 0,
    initiateCheckout: null,
    icMeasured: null,
    metaPurchases: null,
    metaPurchaseValue: null,
    videoPlays: null,
    video3sViews: null,
    thruplays: null,
    videoAvgTimeSec: null,
    videoP25: null,
    videoP50: null,
    videoP75: null,
    videoP95: null,
    videoP100: null,
    ...overrides,
  };
}

function makeOrder(overrides: Partial<DiagnosticRawOrder> = {}): DiagnosticRawOrder {
  return {
    id: "ord-1",
    platform: "hotmart",
    externalOrderId: "HP1001",
    productName: "Produto Teste",
    status: "approved",
    paymentMethod: "pix",
    grossAmount: 47,
    netAmount: 41.2,
    refundedAmount: 0,
    itemRole: "main",
    utmSource: "FB",
    utmCampaign: "Campanha Teste|camp-1",
    utmMedium: "Conjunto Aberto|adset-1",
    utmContent: "CT01_VIDEO_01|ad-1",
    utmTerm: "feed",
    sck: null,
    xcod: null,
    createdAt: "2026-12-17T14:00:00Z",
    approvedAt: "2026-12-17T14:01:00Z",
    ...overrides,
  };
}

function makeInput(
  overrides: Partial<DiagnosticEvaluationInput> = {},
): DiagnosticEvaluationInput {
  return {
    since: "2026-12-17",
    until: "2026-12-17",
    preset: "today",
    dashboardId: "dash-1",
    dashboardName: "Produto Teste",
    attributionView: "exact_utm",
    profile: { ...DEFAULT_FINANCIAL_PROFILE },
    metaRows: [],
    orders: [],
    telemetryEvents: [],
    experiments: [],
    hotmartHealth: HEALTHY_HOTMART,
    activeAdAccountsCount: 1,
    organizationId: "org-1",
    icTrackingConfigured: false,
    commercialIntegrationHealthy: true,
    ...overrides,
  };
}

const CSV_17_12_ROWS: DiagnosticRawMetaRow[] = [
  makeMetaRow({
    adId: "ct01",
    adName: "CT01_VIDEO_01",
    spend: 9.38,
    impressions: 136,
    reach: 120,
    linkClicks: 3,
    landingPageViews: 3,
    icMeasured: false,
    initiateCheckout: null,
    metaPurchases: null,
  }),
  makeMetaRow({
    adId: "ct02",
    adName: "CT02_VIDEO_02",
    spend: 4.13,
    impressions: 68,
    reach: 62,
    linkClicks: 2,
    landingPageViews: 1,
    icMeasured: false,
    initiateCheckout: null,
    metaPurchases: null,
  }),
  makeMetaRow({
    adId: "ct03",
    adName: "CT03_VIDEO_03",
    spend: 3.16,
    impressions: 99,
    reach: 88,
    linkClicks: 1,
    landingPageViews: 1,
    icMeasured: false,
    initiateCheckout: null,
    metaPurchases: null,
  }),
];

test("01. CSV real de 17/12/2026: cálculos exatos por linha, CPC 2,07, totais e conversão necessária 33,34%", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        cpaTarget: 10,
      },
      metaRows: CSV_17_12_ROWS,
      orders: [],
      commercialIntegrationHealthy: false, // simula coluna compras indisponível no CSV
    }),
  );

  const byName = new Map(report.v2.creatives.map((c) => [c.adName, c]));
  const ct01 = byName.get("CT01_VIDEO_01")!;
  const ct02 = byName.get("CT02_VIDEO_02")!;
  const ct03 = byName.get("CT03_VIDEO_03")!;

  assert.equal(ct01.spend, 9.38);
  assert.equal(ct01.cpm, 68.97);
  assert.equal(ct01.ctrLink, 2.21);
  assert.equal(ct01.cpcLink, 3.13);
  assert.equal(ct01.visits, 3);
  assert.equal(ct01.reportedPurchases, null);
  assert.equal(ct01.decision.situation, "Tráfego caro");
  assert.ok(ct01.decision.preliminaryNote?.includes("preliminar"));

  assert.equal(ct02.spend, 4.13);
  assert.equal(ct02.cpm, 60.74);
  assert.equal(ct02.ctrLink, 2.94);
  assert.equal(ct02.cpcLink, 2.07); // 4.13 / 2 = 2.065 -> R$ 2,07 half-up
  assert.equal(ct02.visits, 1);
  assert.equal(ct02.reportedPurchases, null);
  assert.equal(ct02.decision.situation, "Em teste");

  assert.equal(ct03.spend, 3.16);
  assert.equal(ct03.cpm, 31.92);
  assert.equal(ct03.ctrLink, 1.01);
  assert.equal(ct03.cpcLink, 3.16);
  assert.equal(ct03.visits, 1);
  assert.equal(ct03.reportedPurchases, null);
  assert.equal(ct03.decision.situation, "Em teste");

  const { totals } = report.v2;
  assert.equal(totals.spend, 16.67);
  assert.equal(totals.cpm, 55.02);
  assert.equal(totals.ctrLink, 1.98);
  assert.equal(totals.cpcLink, 2.78);
  assert.equal(totals.visits, 5);
  assert.equal(totals.reportedPurchases, null);

  // Sem arredondamento intermediário: (16.67 / 5) / 10 * 100 = 33.34%
  const req = computeRequiredConversionPct(16.67, 5, 10);
  assert.equal(req.pct, 33.34);
  assert.equal(report.v2.verdict.requiredConversionPct, 33.34);
});

test("02. Rodada 3 anúncios × R$ 6/dia × 3 dias: Hoje R$ 16,67, Acumulado R$ 17,06, saldos individuais e geral, sem arquivados alheios", () => {
  const round: DiagnosticTestRound = {
    id: "round-1",
    dashboardId: "dash-1",
    name: "Rodada 01 — 15/12",
    productKey: "default",
    productName: "Produto Teste",
    accountId: "acc-1",
    campaignId: "camp-1",
    participantAdKeys: [
      "org-1::acc-1::ct01",
      "org-1::acc-1::ct02",
      "org-1::acc-1::ct03",
    ],
    startedAt: "2026-12-15",
    endedAt: null,
    status: "running",
    cpaTarget: 10,
    adSpendLimit: 18,
    totalSpendLimit: 54,
    plannedDailyBudgetPerAd: 6,
    plannedDays: 3,
    hypothesis: "Validar 3 vídeos de abertura",
    notes: null,
  };

  const priorRows: DiagnosticRawMetaRow[] = [
    makeMetaRow({ date: "2026-12-15", adId: "ct01", adName: "CT01_VIDEO_01", spend: 0.1 }),
    makeMetaRow({ date: "2026-12-15", adId: "ct02", adName: "CT02_VIDEO_02", spend: 0.02 }),
    makeMetaRow({ date: "2026-12-16", adId: "ct03", adName: "CT03_VIDEO_03", spend: 0.27 }),
    // Arquivado de outra rodada (mesmo nome parecido, ID diferente, NÃO participante)
    makeMetaRow({
      date: "2026-12-15",
      adId: "old_archived_ad",
      adName: "CT01_VIDEO_01",
      effectiveStatus: "ARCHIVED",
      status: "ARCHIVED",
      spend: 25.0,
    }),
  ];

  const todayWithArchived = [
    ...CSV_17_12_ROWS,
    makeMetaRow({
      date: "2026-12-17",
      adId: "old_archived_ad",
      adName: "CT01_VIDEO_01",
      effectiveStatus: "ARCHIVED",
      status: "ARCHIVED",
      spend: 12.0,
    }),
  ];

  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: todayWithArchived,
      roundHistoryMetaRows: priorRows,
      testRounds: [round],
      selectedRoundId: "round-1",
      statusFilter: "active",
      commercialIntegrationHealthy: false,
    }),
  );

  const ledger = report.v2.activeRoundLedger!;
  assert.ok(ledger);
  assert.equal(ledger.periodSpend, 16.67);
  assert.equal(ledger.cumulativeSpend, 17.06);
  assert.equal(ledger.totalRemainingBalance, 36.94);

  const pMap = new Map(ledger.participants.map((p) => [p.adId, p]));
  assert.equal(pMap.get("ct01")?.cumulativeSpend, 9.48);
  assert.equal(pMap.get("ct01")?.remainingBalance, 8.52);
  assert.equal(pMap.get("ct02")?.cumulativeSpend, 4.15);
  assert.equal(pMap.get("ct02")?.remainingBalance, 13.85);
  assert.equal(pMap.get("ct03")?.cumulativeSpend, 3.43);
  assert.equal(pMap.get("ct03")?.remainingBalance, 14.57);
  assert.equal(pMap.has("old_archived_ad"), false);
  assert.equal(report.v2.creatives.some((c) => c.adId === "old_archived_ad"), false);
});

test("03. 50 visitas e 0 IC nunca exibe 'Funil equilibrado' nem 'Conversão do checkout consistente' (não medido vs zero confirmado)", () => {
  // Caso A: Evento IC não instalado/não medido
  const unmeasured = evaluateDiagnosticReport(
    makeInput({
      icTrackingConfigured: false,
      metaRows: [
        makeMetaRow({
          adId: "ad-50",
          adName: "AD_50_VISITAS",
          spend: 151.48,
          impressions: 5000,
          linkClicks: 75,
          outboundClicks: 65,
          landingPageViews: 50,
          initiateCheckout: 0,
          icMeasured: false,
        }),
      ],
      orders: [
        makeOrder({
          externalOrderId: "HP-NOUTM",
          utmCampaign: null,
          utmMedium: null,
          utmContent: null,
          sck: null,
          xcod: null,
        }),
      ],
    }),
  );

  const serializedUnmeasured = JSON.stringify(unmeasured);
  assert.equal(serializedUnmeasured.includes("Funil equilibrado"), false);
  assert.equal(serializedUnmeasured.includes("Conversão do checkout consistente"), false);

  const stage7A = unmeasured.stages.find((s) => s.id === "intencao_checkout")!;
  const stage8A = unmeasured.stages.find((s) => s.id === "conversao_checkout")!;
  assert.equal(stage7A.primaryMetricValue, "Evento não medido");
  assert.equal(stage8A.primaryMetricValue, "Evento não medido");

  const crA = unmeasured.v2.creatives[0];
  const sec3A = crA.detailSections.find((s) => s.id === "pagina")!;
  const sec4A = crA.detailSections.find((s) => s.id === "checkout")!;
  assert.equal(sec3A.summaryText.includes("não medido"), true);
  assert.equal(sec4A.summaryText.includes("Não sabemos quantas pessoas"), true);
  assert.equal(sec4A.statusLabel, "Evento não medido");

  // Caso B: Evento configurado e zero confirmado (0/50 = 0%)
  const zeroConfirmed = evaluateDiagnosticReport(
    makeInput({
      icTrackingConfigured: true,
      metaRows: [
        makeMetaRow({
          adId: "ad-50",
          adName: "AD_50_VISITAS",
          spend: 151.48,
          impressions: 5000,
          linkClicks: 75,
          outboundClicks: 65,
          landingPageViews: 50,
          initiateCheckout: 0,
          icMeasured: true,
        }),
      ],
      orders: [],
    }),
  );

  const serializedZero = JSON.stringify(zeroConfirmed);
  assert.equal(serializedZero.includes("Funil equilibrado"), false);
  assert.equal(serializedZero.includes("Conversão do checkout consistente"), false);

  const stage7B = zeroConfirmed.stages.find((s) => s.id === "intencao_checkout")!;
  const stage8B = zeroConfirmed.stages.find((s) => s.id === "conversao_checkout")!;
  assert.equal(stage7B.primaryMetricValue, "0%");
  assert.equal(stage8B.primaryMetricValue, "Sem inícios de checkout");

  const crB = zeroConfirmed.v2.creatives[0];
  assert.equal(crB.pageToIcRate, 0);
  assert.equal(crB.checkoutConversionRate, null);
  const sec4B = crB.detailSections.find((s) => s.id === "checkout")!;
  assert.equal(sec4B.summaryText, "Sem inícios de checkout para avaliar");
});

test("04. Cobertura UTM Exata: 1 venda sem UTM -> '0 de 1 (0%)' e 0 elegíveis -> '—' (jamais 100%)", () => {
  const oneUnattributed = evaluateDiagnosticReport(
    makeInput({
      metaRows: CSV_17_12_ROWS,
      orders: [
        makeOrder({
          utmCampaign: null,
          utmMedium: null,
          utmContent: null,
          sck: null,
          xcod: null,
        }),
      ],
    }),
  );

  assert.equal(oneUnattributed.v2.utmCoverage.eligibleMainOrdersTotal, 1);
  assert.equal(oneUnattributed.v2.utmCoverage.eligibleExactMatchedOrders, 0);
  assert.equal(oneUnattributed.v2.utmCoverage.coveragePct, 0);
  assert.equal(oneUnattributed.v2.utmCoverage.labelPtBr, "0 de 1 (0%)");
  assert.equal(oneUnattributed.v2.fiveKpis.unattributedSalesCount, 1);

  const stage10One = oneUnattributed.stages.find((s) => s.id === "atribuicao_utm")!;
  assert.equal(stage10One.primaryMetricValue, "0 de 1 (0%)");

  const zeroOrders = evaluateDiagnosticReport(
    makeInput({
      metaRows: CSV_17_12_ROWS,
      orders: [],
    }),
  );
  assert.equal(zeroOrders.v2.utmCoverage.eligibleMainOrdersTotal, 0);
  assert.equal(zeroOrders.v2.utmCoverage.coveragePct, null);
  assert.equal(zeroOrders.v2.utmCoverage.labelPtBr, "—");
  const stage10Zero = zeroOrders.stages.find((s) => s.id === "atribuicao_utm")!;
  assert.equal(stage10Zero.primaryMetricValue, "—");
});

test("05. Integração com erro não fabrica R$ 0,00 e anúncio pausado preserva gasto/compras históricas", () => {
  const broken = evaluateDiagnosticReport(
    makeInput({
      metaRows: CSV_17_12_ROWS,
      orders: [],
      hotmartHealth: BROKEN_HOTMART,
      commercialIntegrationHealthy: false,
    }),
  );

  assert.equal(broken.v2.fiveKpis.attributedSales, null);
  assert.equal(broken.v2.fiveKpis.attributedNetRevenue, null);
  assert.equal(broken.v2.fiveKpis.resultAfterCosts, null);
  assert.equal(broken.v2.creatives[0].reportedPurchases, null);
  assert.equal(broken.v2.creatives[0].netRevenue, null);

  const pausedWithHistory = evaluateDiagnosticReport(
    makeInput({
      metaRows: [
        makeMetaRow({
          adId: "paused-ad",
          adName: "AD_PAUSADO_ANTIGO",
          effectiveStatus: "PAUSED",
          status: "PAUSED",
          pausedAt: "2026-12-17",
          spend: 42.5,
          impressions: 1800,
          linkClicks: 36,
          landingPageViews: 30,
        }),
      ],
      orders: [
        makeOrder({
          utmContent: "AD_PAUSADO_ANTIGO|paused-ad",
          netAmount: 47,
        }),
      ],
      statusFilter: "all_non_archived",
    }),
  );

  assert.equal(pausedWithHistory.v2.creatives.length, 1);
  const pausedCr = pausedWithHistory.v2.creatives[0];
  assert.equal(pausedCr.spend, 42.5);
  assert.equal(pausedCr.reportedPurchases, 1);
  assert.equal(pausedCr.decision.recommendPause, false);
});

test("06. Multi-conta e multi-produto isolam anúncios de nome idêntico e mantêm templates separados", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: [
        makeMetaRow({
          organizationId: "org-1",
          adAccountId: "acc-A",
          adAccountName: "Conta Renave",
          adId: "111",
          adName: "VIDEO_ABERTURA",
          spend: 20,
          impressions: 1000,
          linkClicks: 25,
          landingPageViews: 20,
        }),
        makeMetaRow({
          organizationId: "org-1",
          adAccountId: "acc-B",
          adAccountName: "Conta Carro Usado",
          adId: "222",
          adName: "VIDEO_ABERTURA",
          spend: 50,
          impressions: 2000,
          linkClicks: 40,
          landingPageViews: 32,
        }),
      ],
      orders: [
        makeOrder({
          externalOrderId: "HP-CONTA-B",
          utmContent: "VIDEO_ABERTURA|222",
          netAmount: 41,
        }),
      ],
    }),
  );

  assert.equal(report.v2.creatives.length, 2);
  const a = report.v2.creatives.find((c) => c.adAccountId === "acc-A")!;
  const b = report.v2.creatives.find((c) => c.adAccountId === "acc-B")!;
  assert.notEqual(a.compositeKey, b.compositeKey);
  assert.equal(a.spend, 20);
  assert.equal(a.reportedPurchases, 0);
  assert.equal(b.spend, 50);
  assert.equal(b.reportedPurchases, 1);

  assert.equal(REFERENCE_TEMPLATES.renave_na_pratica.isReferenceActivated, false);
  assert.equal(REFERENCE_TEMPLATES.carro_usado_sem_cilada.isReferenceActivated, false);
});

test("07. Um pedido + três adicionais (bumps) e duplicação webhook/API não quadruplicam compras nem gasto", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      metaRows: [
        makeMetaRow({
          adId: "ad-bump",
          adName: "AD_BUMP",
          spend: 30,
          impressions: 1500,
          linkClicks: 30,
          landingPageViews: 25,
        }),
      ],
      orders: [
        makeOrder({
          id: "m-1",
          externalOrderId: "HP555000",
          status: "approved",
          itemRole: "main",
          utmContent: "AD_BUMP|ad-bump",
          grossAmount: 47,
          netAmount: 41,
        }),
        makeOrder({
          id: "b-1",
          externalOrderId: "HP555000C2",
          status: "approved",
          itemRole: "bump",
          utmContent: "AD_BUMP|ad-bump",
          grossAmount: 19,
          netAmount: 17,
        }),
        makeOrder({
          id: "b-2",
          externalOrderId: "HP555000C3",
          status: "approved",
          itemRole: "bump",
          utmContent: "AD_BUMP|ad-bump",
          grossAmount: 27,
          netAmount: 24,
        }),
        makeOrder({
          id: "b-3",
          externalOrderId: "HP555000C4",
          status: "approved",
          itemRole: "upsell",
          utmContent: "AD_BUMP|ad-bump",
          grossAmount: 37,
          netAmount: 33,
        }),
        // Duplicata vinda via webhook + API do mesmo HP555000
        makeOrder({
          id: "m-1-dup",
          externalOrderId: "HP555000",
          status: "pending",
          itemRole: "main",
          utmContent: "AD_BUMP|ad-bump",
          grossAmount: 47,
          netAmount: 41,
        }),
      ],
    }),
  );

  const cr = report.v2.creatives[0];
  assert.equal(cr.spend, 30);
  assert.equal(cr.linkedMainOrders, 1);
  assert.equal(cr.linkedItemsSold, 4);
  assert.equal(cr.reportedPurchases, 1);
  assert.equal(cr.observedCpa, 30);
  assert.equal(cr.netRevenue, 115); // 41 + 17 + 24 + 33
  assert.equal(report.v2.fiveKpis.mediaSpend, 30);
  assert.equal(report.v2.fiveKpis.attributedSales, 1);
});

test("08. Denominadores zero, imagem estática, vídeo curto <15s, ausência de outbound, CPA sem meta e dia parcial", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        netRevenuePerOrder: null,
        cpaTarget: null,
      },
      isPartialDay: true,
      metaRows: [
        makeMetaRow({
          adId: "zero-all",
          adName: "AD_ZERO",
          spend: 0,
          impressions: 0,
          linkClicks: 0,
          landingPageViews: 0,
        }),
        makeMetaRow({
          adId: "img-static",
          adName: "AD_IMAGEM",
          creativeFormat: "image",
          spend: 12,
          impressions: 800,
          linkClicks: 16,
          outboundClicks: null,
          landingPageViews: 10,
        }),
        makeMetaRow({
          adId: "short-vid",
          adName: "AD_CURTO_9S",
          creativeFormat: "video",
          videoDurationSec: 9,
          videoPlays: 400,
          video3sViews: 200,
          thruplays: 120,
          videoP100: 100,
          spend: 15,
          impressions: 1000,
          linkClicks: 20,
          outboundClicks: null,
          landingPageViews: 15,
        }),
      ],
    }),
  );

  const byAd = new Map(report.v2.creatives.map((c) => [c.adId, c]));
  const zeroAd = byAd.get("zero-all")!;
  assert.equal(zeroAd.cpm, null);
  assert.equal(zeroAd.ctrLink, null);
  assert.equal(zeroAd.cpcLink, null);
  assert.equal(zeroAd.costPerVisit, null);

  const imgAd = byAd.get("img-static")!;
  assert.equal(imgAd.hookRate, null);
  assert.equal(imgAd.holdRate15s, null);
  assert.equal(imgAd.connectRateIsApprox, true);
  assert.equal(
    imgAd.detailSections[0].items.find((i) => i.key === "hook")?.value,
    "Não se aplica",
  );

  const shortVid = byAd.get("short-vid")!;
  assert.equal(shortVid.isShortVideo, true);
  assert.equal(shortVid.holdRate15s, null);
  assert.equal(shortVid.shortVideoCompletionRate, 25); // 100 / 400 = 25%

  // Nunca mostrar código interno "Configure L"
  assert.equal(JSON.stringify(report).includes("Configure L"), false);
  const stage11 = report.stages.find((s) => s.id === "unidade_economica")!;
  assert.equal(stage11.primaryMetricValue, "Definir meta de custo por compra");
});

test("09. Consistência de detalhe individual (CT02 isolado) e sincronização de filtro entre tabela, gráfico e parecer", () => {
  const report = evaluateDiagnosticReport(
    makeInput({
      selectedCampaignId: "camp-A",
      metaRows: [
        makeMetaRow({
          ...CSV_17_12_ROWS[0],
          campaignId: "camp-B",
          campaignName: "Campanha Outra",
        }),
        makeMetaRow({
          ...CSV_17_12_ROWS[1],
          campaignId: "camp-A",
          campaignName: "Campanha Alvo",
        }),
      ],
      commercialIntegrationHealthy: false,
    }),
  );

  assert.equal(report.v2.creatives.length, 1);
  const ct02 = report.v2.creatives[0];
  assert.equal(ct02.adName, "CT02_VIDEO_02");
  assert.equal(report.v2.totals.spend, 4.13);
  assert.equal(report.v2.fiveKpis.mediaSpend, 4.13);

  // Fórmula preenchida de Entender usa exclusivamente CT02 (R$ 4,13 e 68 impressões, nunca 136 do CT01)
  const cpmExplain = ct02.headerExplains.cpm;
  assert.equal(cpmExplain.filledFormula.includes("4,13"), true);
  assert.equal(cpmExplain.filledFormula.includes("68"), true);
  assert.equal(cpmExplain.filledFormula.includes("CT01"), false);
});

test("10. Anúncio rentável com CPM alto não recebe pausa por CPM; teto esgotado sem amostra não condena peça", () => {
  const profitableOrders = Array.from({ length: 10 }, (_, idx) => {
    const day = 15 + (idx % 3); // 3 dias distintos de venda
    return makeOrder({
      id: `win-${idx}`,
      externalOrderId: `HPWIN-${idx}`,
      utmContent: "WINNER_HIGH_CPM|win-1",
      netAmount: 45,
      createdAt: `2026-12-${day}T15:00:00Z`,
    });
  });

  const report = evaluateDiagnosticReport(
    makeInput({
      since: "2026-12-15",
      until: "2026-12-17",
      profile: {
        ...DEFAULT_FINANCIAL_PROFILE,
        cpaTarget: 25,
        adTestLimit: 20,
      },
      metaRows: [
        makeMetaRow({
          date: "2026-12-15",
          adId: "win-1",
          adName: "WINNER_HIGH_CPM",
          spend: 40,
          impressions: 460,
          linkClicks: 20,
          outboundClicks: 18,
          landingPageViews: 15,
          initiateCheckout: 8,
          icMeasured: true,
        }),
        makeMetaRow({
          date: "2026-12-16",
          adId: "win-1",
          adName: "WINNER_HIGH_CPM",
          spend: 40,
          impressions: 470,
          linkClicks: 20,
          outboundClicks: 18,
          landingPageViews: 15,
          initiateCheckout: 8,
          icMeasured: true,
        }),
        makeMetaRow({
          date: "2026-12-17",
          adId: "win-1",
          adName: "WINNER_HIGH_CPM",
          spend: 40,
          impressions: 470, // total 1400 imp, R$ 120 -> CPM = R$ 85,71 (> R$ 45)
          linkClicks: 20,
          outboundClicks: 19,
          landingPageViews: 15,
          initiateCheckout: 9,
          icMeasured: true,
        }),
        makeMetaRow({
          adId: "inconcl-1",
          adName: "TETO_SEM_AMOSTRA",
          spend: 22, // acima do limite R$ 20
          impressions: 300, // < 500 imp, 2 visitas (< 3)
          linkClicks: 3,
          landingPageViews: 2,
          icMeasured: true,
          initiateCheckout: 0,
        }),
      ],
      orders: profitableOrders,
    }),
  );

  const win = report.v2.creatives.find((c) => c.adId === "win-1")!;
  assert.ok((win.cpm ?? 0) > 45);
  assert.equal(win.decision.recommendPause, false);
  assert.equal(win.decision.situation, "Vencedor");

  const inconcl = report.v2.creatives.find((c) => c.adId === "inconcl-1")!;
  assert.equal(inconcl.decision.ruleId, "v2_ceiling_inconclusive");
  assert.equal(inconcl.decision.situation.toLowerCase().includes("inconclusiv"), true);
  assert.equal(inconcl.decision.recommendPause, false);
  assert.equal(inconcl.decision.headline.toLowerCase().includes("inconclusiv"), true);
});

test("11. Estados de vazio, erro parcial e fórmulas 'Entender' sempre livres de undefined/NaN", () => {
  const onlyPaused = evaluateDiagnosticReport(
    makeInput({
      statusFilter: "active",
      metaRows: [
        makeMetaRow({
          adId: "p-1",
          adName: "PAUSADO_1",
          effectiveStatus: "PAUSED",
          status: "PAUSED",
          spend: 19,
          impressions: 900,
        }),
      ],
    }),
  );

  assert.equal(onlyPaused.v2.creatives.length, 0);
  assert.equal(onlyPaused.v2.emptyActiveState.isEmptyActive, true);
  assert.equal(onlyPaused.v2.emptyActiveState.pausedAdsAvailableCount, 1);
  assert.equal(onlyPaused.v2.verdict.primaryActionTarget.type, "include_paused");

  // Checar que nenhuma explicação tem "undefined" ou "NaN"
  const fullCheck = evaluateDiagnosticReport(
    makeInput({
      metaRows: CSV_17_12_ROWS,
      commercialIntegrationHealthy: false,
    }),
  );
  const formulasText = JSON.stringify(
    fullCheck.v2.creatives.map((c) => ({
      headers: c.headerExplains,
      sections: c.detailSections,
    })),
  );
  assert.equal(formulasText.includes("NaN"), false);
  assert.equal(formulasText.includes("undefined"), false);
});

test("12. Garantia read-only na Meta e compatibilidade contínua dos filtros/Resumos existentes", () => {
  // Verifica que resolveDiagnosticoFilters preserva links legados (preset/view/mode) e novos campos v2
  const legacyParsed = resolveDiagnosticoFilters({
    preset: "last_30d",
    mode: "avancado",
    status: "with_paused",
  });
  assert.equal(legacyParsed.tab, "avancado");
  assert.equal(legacyParsed.status, "all_non_archived");
  assert.equal(legacyParsed.preset, "last_30d");

  // Scan estático contra chamadas de escrita à Graph API da Meta nos diretórios do diagnóstico/meta
  const root = process.cwd();
  const scanDirs = [
    "src/lib/meta",
    "src/lib/diagnostico",
    "src/components/diagnostico",
    "src/app/api/diagnostico",
    "src/app/api/meta",
  ];
  const violations: string[] = [];

  const ALLOWED_EXPLICIT_WRITE_MODULES = new Set([
    "src/lib/meta/manage-service.ts",
  ]);

  for (const relDir of scanDirs) {
    const absDir = path.join(root, relDir);
    if (!fs.existsSync(absDir)) continue;
    for (const entry of fs.readdirSync(absDir)) {
      if (!entry.endsWith(".ts") && !entry.endsWith(".tsx")) continue;
      const relPath = `${relDir}/${entry}`;
      const content = fs.readFileSync(path.join(absDir, entry), "utf8");
      if (/graph\.facebook\.com[\s\S]{0,240}method:\s*["'](POST|PUT|PATCH|DELETE)["']/i.test(content)) {
        if (ALLOWED_EXPLICIT_WRITE_MODULES.has(relPath)) {
          assert.match(content, /raw\.confirm\s*!==\s*true/, `${relPath} must require confirm === true`);
          assert.match(content, /verifyOwnerAccountMatches/, `${relPath} must verify account ownership`);
          assert.match(content, /writeAuditLog/, `${relPath} must record audit logs`);
        } else {
          violations.push(relPath);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("13. Filtro 'Somente ativos' exibe apenas os 3 criativos realmente ACTIVE e exclui excluídos, arquivados, desativados e fora de ordem", () => {
  const liveCatalog: LiveMetaAccountAdsCatalog = {
    fetchedOk: true,
    complete: true,
    ads: new Map([
      ["ct-1", { effective_status: "ACTIVE", paused_at: null, budget: 20, budget_type: "ABO", creative_format: "video", thumbnail_url: "https://cdn/1.jpg", adset_id: "as-1", campaign_id: "c-1" }],
      ["ct-2", { effective_status: "ACTIVE", paused_at: null, budget: 20, budget_type: "ABO", creative_format: "video", thumbnail_url: "https://cdn/2.jpg", adset_id: "as-1", campaign_id: "c-1" }],
      ["ct-3", { effective_status: "ACTIVE", paused_at: null, budget: 20, budget_type: "ABO", creative_format: "video", thumbnail_url: "https://cdn/3.jpg", adset_id: "as-1", campaign_id: "c-1" }],
      ["v2-paused", { effective_status: "PAUSED", paused_at: "2026-12-17T08:00:00Z", budget: 20, budget_type: "ABO", creative_format: "video", thumbnail_url: null, adset_id: "as-2", campaign_id: "c-1" }],
      ["v2-camp-paused", { effective_status: "CAMPAIGN_PAUSED", paused_at: "2026-12-17T08:00:00Z", budget: 20, budget_type: "ABO", creative_format: "video", thumbnail_url: null, adset_id: "as-2", campaign_id: "c-2" }],
      ["v2-adset-paused", { effective_status: "ADSET_PAUSED", paused_at: "2026-12-17T08:00:00Z", budget: 20, budget_type: "ABO", creative_format: "video", thumbnail_url: null, adset_id: "as-3", campaign_id: "c-1" }],
    ]),
    adsets: new Map(),
    campaigns: new Map(),
  };

  const deletedV1Names = [
    ["v1-1", "AD_03N_VIDEO_V1"],
    ["v1-2", "AD_02N_VIDEO_V1"],
    ["v1-3", "AD_09N_VIDEO_V1"],
    ["v1-4", "AD_07N_VIDEO_V1"],
    ["v1-5", "AD_02_VIDEO_V1"],
    ["v1-6", "AD_04_VIDEO_V1"],
  ] as const;

  for (const [id] of deletedV1Names) {
    assert.equal(resolveAdStatusFromCatalog(id, liveCatalog, null, "ACTIVE"), "DELETED");
  }
  assert.equal(resolveAdStatusFromCatalog("csv_imported_ad", liveCatalog, null, "ACTIVE"), "ACTIVE");
  assert.equal(parseImportedMetaStatus("Desativado"), "PAUSED");
  assert.equal(parseImportedMetaStatus("Ativo"), "ACTIVE");
  assert.equal(parseImportedMetaStatus("Arquivado"), "ARCHIVED");
  assert.equal(
    resolveEffectiveMetaAdStatus({
      adEffectiveStatus: "ACTIVE",
      campaignEffectiveStatus: "PAUSED",
    }),
    "CAMPAIGN_PAUSED",
  );

  const metaRows: DiagnosticRawMetaRow[] = [
    makeMetaRow({ date: "2026-12-17", adId: "ct-1", adName: "CT01_VIDEO_01", effectiveStatus: "ACTIVE", status: "ACTIVE", spend: 11.72, impressions: 176 }),
    makeMetaRow({ date: "2026-12-17", adId: "ct-2", adName: "CT02_VIDEO_02", effectiveStatus: "ACTIVE", status: "ACTIVE", spend: 5.28, impressions: 99 }),
    makeMetaRow({ date: "2026-12-17", adId: "ct-3", adName: "CT03_VIDEO_03", effectiveStatus: "ACTIVE", status: "ACTIVE", spend: 4.86, impressions: 153 }),
    // Out-of-order: newer PAUSED row appears BEFORE older ACTIVE row!
    makeMetaRow({ date: "2026-12-17", adId: "v2-paused", adName: "AD_02N_VIDEO_V2", effectiveStatus: "PAUSED", status: "PAUSED", spend: 0, impressions: 0 }),
    makeMetaRow({ date: "2026-12-14", adId: "v2-paused", adName: "AD_02N_VIDEO_V2", effectiveStatus: "ACTIVE", status: "ACTIVE", spend: 15, impressions: 300 }),
    makeMetaRow({ date: "2026-12-17", adId: "v2-camp-paused", adName: "AD_09N_VIDEO_V2", effectiveStatus: "CAMPAIGN_PAUSED", status: "CAMPAIGN_PAUSED", spend: 8, impressions: 150 }),
    makeMetaRow({ date: "2026-12-17", adId: "v2-adset-paused", adName: "AD_07N_VIDEO_V2", effectiveStatus: "ADSET_PAUSED", status: "ADSET_PAUSED", spend: 6, impressions: 120 }),
    makeMetaRow({ date: "2026-12-17", adId: "disapproved-1", adName: "AD_REJEITADO", effectiveStatus: "DISAPPROVED", status: "DISAPPROVED", spend: 2, impressions: 40 }),
    makeMetaRow({ date: "2026-12-17", adId: "pending-1", adName: "AD_EM_ANALISE", effectiveStatus: "PENDING_REVIEW", status: "PENDING_REVIEW", spend: 1, impressions: 20 }),
    ...deletedV1Names.map(([id, name]) =>
      makeMetaRow({
        date: "2026-12-14",
        adId: id,
        adName: name,
        effectiveStatus: resolveAdStatusFromCatalog(id, liveCatalog, null, "ACTIVE"),
        status: resolveAdStatusFromCatalog(id, liveCatalog, null, "ACTIVE"),
        spend: 17.73,
        impressions: 350,
      }),
    ),
  ];

  const activeOnly = evaluateDiagnosticReport(
    makeInput({
      since: "2026-12-14",
      until: "2026-12-17",
      statusFilter: "active",
      metaRows,
    }),
  );
  assert.deepEqual(
    activeOnly.v2.creatives.map((c) => c.adName).sort(),
    ["CT01_VIDEO_01", "CT02_VIDEO_02", "CT03_VIDEO_03"],
  );

  // Even inside an active test round, Somente ativos hides paused participants from table while preserving spend in ledger
  const round: DiagnosticTestRound = {
    id: "round-strict",
    dashboardId: "dash-1",
    name: "Rodada Strict",
    productKey: "vistoria",
    productName: "Vistoria",
    accountId: "acc-1",
    campaignId: "camp-1",
    participantAdKeys: ["ct-1", "v2-paused"],
    startedAt: "2026-12-14",
    endedAt: null,
    adSpendLimit: 30,
    totalSpendLimit: 60,
    cpaTarget: 20,
    plannedDailyBudgetPerAd: 10,
    plannedDays: 3,
    hypothesis: null,
    status: "running",
    notes: null,
  };
  const roundReport = evaluateDiagnosticReport(
    makeInput({
      since: "2026-12-14",
      until: "2026-12-17",
      statusFilter: "active",
      testRounds: [round],
      selectedRoundId: round.id,
      metaRows,
    }),
  );
  assert.deepEqual(
    roundReport.v2.creatives.map((c) => c.adName),
    ["CT01_VIDEO_01"],
  );
  assert.equal(roundReport.v2.activeRoundLedger?.hiddenPausedParticipantsCount, 1);
  assert.equal(roundReport.v2.activeRoundLedger?.cumulativeSpend, 26.72); // 11.72 + 15

  const nonArchived = evaluateDiagnosticReport(
    makeInput({
      since: "2026-12-14",
      until: "2026-12-17",
      statusFilter: "all_non_archived",
      metaRows,
    }),
  );
  assert.equal(nonArchived.v2.creatives.length, 8); // 3 active + 3 v2 disabled + disapproved + pending (no 6 deleted v1)

  const withArchived = evaluateDiagnosticReport(
    makeInput({
      since: "2026-12-14",
      until: "2026-12-17",
      statusFilter: "with_archived",
      metaRows,
    }),
  );
  assert.equal(withArchived.v2.creatives.length, 14); // includes all 6 deleted _V1 ads with historical spend preserved
});
