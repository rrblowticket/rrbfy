import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBudgetSuggestion,
  isSupportedIsoCurrency,
} from "@/lib/diagnostico/decision/budget-suggestion";
import { buildTemporalComparison } from "@/lib/diagnostico/decision/temporal-comparison";
import { evaluateCampaignDecision } from "@/lib/diagnostico/decision/decision-engine";
import { evaluateDiagnosticReport } from "@/lib/diagnostico/engine";
import { DEFAULT_FINANCIAL_PROFILE, computeProductEconomics } from "@/lib/diagnostico/profiles";
import { DEFAULT_LOW_TICKET } from "@/lib/diagnostico/low-ticket";
import { defaultDecisionSettings } from "@/lib/diagnostico/decision/decision-config";
import { evaluateCampaignIntelligence } from "@/lib/diagnostico/intelligence";
import { computeAggregatedMetrics } from "@/lib/diagnostico/engine";
import type {
  ConsolidatedCheckout,
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  HotmartChannelHealthSummary,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";

const CAMP_ID = "12000000000010";
const ADSET_ID = "12000000000020";

const HEALTHY_HOTMART: HotmartChannelHealthSummary = {
  api: {
    status: "connected",
    message: "OK",
    lastSuccessAt: "2026-12-20T12:00:00Z",
  },
  webhook: {
    configured: true,
    status: "healthy",
    message: "OK",
    lastEventAt: "2026-12-20T12:00:00Z",
  },
};

function makeProfile(overrides?: Partial<ProductFinancialProfileInput>): ProductFinancialProfileInput {
  return {
    ...DEFAULT_FINANCIAL_PROFILE,
    id: "prof-1",
    productKey: `campaign:${CAMP_ID}`,
    productName: "Oferta Teste",
    netRevenuePerOrder: 22,
    additionalVariableCost: 1,
    targetMarginPct: 20,
    benchmarks: {
      ...DEFAULT_FINANCIAL_PROFILE.benchmarks,
      lowTicket: {
        ...DEFAULT_LOW_TICKET,
        price: 27.9,
        rates: { ...DEFAULT_LOW_TICKET.rates },
        decision: defaultDecisionSettings(),
      },
    },
    ...overrides,
  };
}

function makeRows(
  dates: string[],
  patch?: Partial<DiagnosticRawMetaRow>,
): DiagnosticRawMetaRow[] {
  return dates.map((date) => ({
    adAccountId: "acc-1",
    currency: "BRL",
    date,
    campaignId: CAMP_ID,
    campaignName: "Campanha Real",
    adsetId: ADSET_ID,
    adsetName: "Conjunto Real",
    adId: "12000000000030",
    adName: "Criativo Real",
    spend: 50,
    impressions: 2000,
    reach: 1500,
    linkClicks: 150,
    outboundClicks: 140,
    landingPageViews: 130,
    lpvMeasured: true,
    addToCart: 0,
    initiateCheckout: 30,
    icMeasured: true,
    icValueAvailable: true,
    creativeFormat: "video",
    video3sViews: 700,
    thruplays: 180,
    videoPlays: 900,
    videoP100: 90,
    ...patch,
  }));
}

describe("monetary & currency hardening (audit #6)", () => {
  it("reduces R$ 0,50 by 25% to R$ 0,38 without inventing a R$ 1,00 floor", () => {
    const res = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "Micro CBO",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "50", // R$ 0,50
      },
      action: "decrease",
      adjustmentPct: 25,
    });
    assert.equal(res.available, true);
    assert.equal(res.currentBudgetMajor, 0.5);
    assert.equal(res.suggestedBudgetMajor, 0.38);
    assert.ok(res.suggestedBudgetMajor! < res.currentBudgetMajor!);
    assert.equal(res.absDiff, -0.12);
  });

  it("rejects fake 3-letter currencies and mismatched currencies", () => {
    assert.equal(isSupportedIsoCurrency("XYZ"), null);
    assert.equal(isSupportedIsoCurrency("INVALID"), null);
    assert.equal(isSupportedIsoCurrency("BRL"), "BRL");
    assert.equal(isSupportedIsoCurrency("JPY"), "JPY");

    const invalid = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "FakeCur",
        accountId: "999",
        currency: "XYZ",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
      action: "increase",
      adjustmentPct: 20,
    });
    assert.equal(invalid.available, false);

    const mismatch = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "Mismatch",
        accountId: "999",
        currency: "USD",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
      action: "increase",
      adjustmentPct: 20,
      expectedCurrency: "BRL",
    });
    assert.equal(mismatch.available, false);
    assert.match(mismatch.reason, /incompatíveis/i);
  });

  it("handles zero-decimal currencies (JPY) and blocks rounding reversal", () => {
    const jpyOk = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "JPY",
        accountId: "999",
        currency: "JPY",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "1000",
      },
      action: "decrease",
      adjustmentPct: 25,
    });
    assert.equal(jpyOk.available, true);
    assert.equal(jpyOk.suggestedBudgetMajor, 750);

    // 1 JPY with -25% rounds back to 1 JPY -> must block instead of returning no-op
    const jpyTiny = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "JPY Tiny",
        accountId: "999",
        currency: "JPY",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "1",
      },
      action: "decrease",
      adjustmentPct: 25,
    });
    assert.equal(jpyTiny.available, false);
  });
});

describe("strict temporal comparison guards (audit #2)", () => {
  const base = {
    label: "3d atual",
    days: 3,
    isComplete: true,
    timezone: "America/Sao_Paulo",
    objectId: CAMP_ID,
    currency: "BRL",
    spend: 300,
    purchases: 10,
    cpa: 30,
    roas: 2,
    profit: 100,
  };

  it("blocks comparison with different timezones, incomplete period, different object, or currency", () => {
    assert.equal(
      buildTemporalComparison({
        current: base,
        previous: { ...base, timezone: "UTC" },
      }).comparable,
      false,
    );
    assert.equal(
      buildTemporalComparison({
        current: base,
        previous: { ...base, isComplete: false },
      }).comparable,
      false,
    );
    assert.equal(
      buildTemporalComparison({
        current: base,
        previous: { ...base, objectId: "other-camp" },
      }).comparable,
      false,
    );
    assert.equal(
      buildTemporalComparison({
        current: base,
        previous: { ...base, currency: "USD" },
      }).comparable,
      false,
    );
  });
});

describe("integration through evaluateDiagnosticReport (audit #1, #3, #4, #5, #7)", () => {
  it("evaluates healthy campaign with ZERO sales as CONSIDERAR PAUSA (no longer broken by 0 sales)", () => {
    const profile = makeProfile();
    const rows = makeRows(["2026-12-18", "2026-12-19", "2026-12-20"], { spend: 60 }); // 180 >= 100 limit
    const report = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "last_7_delivery_days",
      dashboardId: "dash-1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile,
      metaRows: rows,
      orders: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      icTrackingConfigured: true,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      isPartialDay: false,
      decisionBudget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "Campanha Real",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
      cooldownHistoryConfirmed: false,
    });

    assert.ok(report.decision);
    assert.equal(report.decision.decision, "CONSIDERAR PAUSA");
    assert.equal(report.decision.snapshot.cpa, null);
    assert.equal(report.decision.cooldownStatus, "unknown");
    assert.ok(report.decision.limitations.some((l) => /histórico.*alterações/i.test(l)));
  });

  it("blocks financial decisions when an unattributed approved order exists in period", () => {
    const profile = makeProfile();
    const rows = makeRows(["2026-12-18", "2026-12-19", "2026-12-20"], { spend: 60 });
    const unattrOrder: DiagnosticRawOrder = {
      id: "ord-1",
      externalOrderId: "HP999",
      platform: "hotmart",
      productName: "Outro Produto",
      status: "approved",
      paymentMethod: "pix",
      grossAmount: 27.9,
      netAmount: 22,
      createdAt: "2026-12-19T12:00:00Z",
      date: "2026-12-19",
      utmSource: null,
      utmCampaign: null,
      utmMedium: null,
      utmContent: null,
      utmTerm: null,
      sck: null,
      xcod: null,
    } as DiagnosticRawOrder;

    const report = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "last_7_delivery_days",
      dashboardId: "dash-1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile,
      metaRows: rows,
      orders: [unattrOrder],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      icTrackingConfigured: true,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      isPartialDay: false,
    });

    assert.ok(report.decision);
    assert.equal(report.decision.decision, "DADOS INSUFICIENTES");
  });

  it("blocks ESCALAR when cooldown is active and when temporal CPA deteriorates > 25%", () => {
    const profile = makeProfile();
    const dates = ["2026-12-18", "2026-12-19", "2026-12-20"];
    const rows = makeRows(dates, {
      spend: 15,
      impressions: 2500,
      reach: 1800,
      linkClicks: 160,
      outboundClicks: 150,
      landingPageViews: 140,
      initiateCheckout: 36,
      video3sViews: 900,
      thruplays: 250,
    });
    const sales: ConsolidatedCheckout[] = Array.from({ length: 45 }, (_, i) => ({
      checkoutRootKey: `s-${i}`,
      platform: "hotmart",
      date: dates[i % 3],
      createdAt: `${dates[i % 3]}T12:00:00Z`,
      status: "approved",
      paymentMethod: "pix",
      grossTotal: i % 4 === 0 ? 47.8 : 27.9,
      netTotal: i % 4 === 0 ? 38 : 22,
      itemsCount: i % 4 === 0 ? 2 : 1,
      hasBumpOrUpsell: i % 4 === 0,
      bumpItemsCount: i % 4 === 0 ? 1 : 0,
      mainProductName: "Oferta Teste",
      parsedCampaignName: null,
      parsedCampaignId: CAMP_ID,
      parsedAdsetName: null,
      parsedAdsetId: ADSET_ID,
      parsedAdName: null,
      parsedAdId: "12000000000030",
      hasAnyUtmOrTracking: true,
      matchedCampaignId: CAMP_ID,
      matchedAdsetId: ADSET_ID,
      matchedAdId: "12000000000030",
      attributionState: "matched_entity",
    }));
    const summary = computeAggregatedMetrics({
      rows,
      exactCheckouts: sales,
      unattributedCheckouts: [],
    });
    const economics = computeProductEconomics(
      profile,
      summary.spend,
      summary.exactNetRevenue,
      summary.exactCheckoutsApproved,
      summary.exactGrossRevenue / summary.exactCheckoutsApproved,
      summary.exactNetRevenue / summary.exactCheckoutsApproved,
    );
    const analysis = evaluateCampaignIntelligence({
      summary,
      rows,
      checkouts: sales,
      profile,
      economics,
      commercialConfirmed: true,
      icTrackingConfigured: true,
      historicalGap: false,
      deliveryDays: 3,
      partialDay: false,
    });

    // Active cooldown (changed 10h ago with 48h cooldown) -> downgrades ESCALAR to MANTER
    const cooldownRes = evaluateCampaignDecision({
      campaignLinkedToOffer: true,
      level: "campaign",
      objectId: CAMP_ID,
      analysis,
      summary,
      profile,
      economics,
      commercialConfirmed: true,
      historicalGap: false,
      mediaCurrencies: ["BRL"],
      deliveryDays: 3,
      partialDay: false,
      nowIso: "2026-12-21T10:00:00Z",
      cooldownHistoryConfirmed: true,
      lastBudgetChangeAt: "2026-12-21T00:00:00Z",
      budget: {
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "Camp",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
    });
    assert.equal(cooldownRes.cooldownStatus, "active");
    assert.equal(cooldownRes.decision, "MANTER");

    // Deteriorating CPA (+50% vs previous) -> downgrades ESCALAR to MANTER
    const driftRes = evaluateCampaignDecision({
      campaignLinkedToOffer: true,
      level: "campaign",
      objectId: CAMP_ID,
      analysis,
      summary,
      profile,
      economics,
      commercialConfirmed: true,
      historicalGap: false,
      mediaCurrencies: ["BRL"],
      deliveryDays: 3,
      partialDay: false,
      cooldownHistoryConfirmed: true,
      externalCooldownConfirmed: true,
      lastBudgetChangeAt: null,
      previousSnapshot: {
        label: "3d anteriores",
        days: 3,
        isComplete: true,
        timezone: "America/Sao_Paulo",
        objectId: CAMP_ID,
        currency: "BRL",
        spend: 20,
        purchases: 45,
        cpa: 0.44, // current CPA = 1.00 -> +127% worse!
        roas: 50,
        profit: 1100,
      },
    });
    assert.equal(driftRes.decision, "MANTER");
    assert.match(driftRes.confidenceReason, /deterioração/i);
  });

  it("blocks duplicate granularities and mixed currencies in evaluateCampaignDecision", () => {
    const profile = makeProfile();
    const rows = makeRows(["2026-12-18", "2026-12-19", "2026-12-20"]);
    const summary = computeAggregatedMetrics({ rows, exactCheckouts: [], unattributedCheckouts: [] });
    const economics = computeProductEconomics(profile, summary.spend, 0, 0, null, null);
    const analysis = evaluateCampaignIntelligence({
      summary,
      rows,
      checkouts: [],
      profile,
      economics,
      commercialConfirmed: true,
      icTrackingConfigured: true,
      historicalGap: false,
      deliveryDays: 3,
      partialDay: false,
    });

    const dup = evaluateCampaignDecision({
      campaignLinkedToOffer: true,
      level: "campaign",
      analysis,
      summary,
      profile,
      economics,
      commercialConfirmed: true,
      historicalGap: false,
      duplicateLevel: true,
      deliveryDays: 3,
      partialDay: false,
    });
    assert.equal(dup.decision, "DADOS INSUFICIENTES");

    const mixedCur = evaluateCampaignDecision({
      campaignLinkedToOffer: true,
      level: "campaign",
      analysis,
      summary,
      profile,
      economics,
      commercialConfirmed: true,
      historicalGap: false,
      mediaCurrencies: ["BRL", "USD"],
      deliveryDays: 3,
      partialDay: false,
    });
    assert.equal(mixedCur.decision, "DADOS INSUFICIENTES");
  });

  it("distinguishes unviable target margin from structural/observed operational loss", () => {
    const profile = makeProfile({
      netRevenuePerOrder: 20,
      additionalVariableCost: 2,
      targetMarginPct: 95, // net is positive (18 > 0), only target margin is unrealistic!
    });
    const rows = makeRows(["2026-12-18", "2026-12-19", "2026-12-20"], { spend: 10 });
    const summary = computeAggregatedMetrics({ rows, exactCheckouts: [], unattributedCheckouts: [] });
    const economics = computeProductEconomics(profile, summary.spend, 0, 0, null, null);
    const analysis = evaluateCampaignIntelligence({
      summary,
      rows,
      checkouts: [],
      profile,
      economics,
      commercialConfirmed: true,
      icTrackingConfigured: true,
      historicalGap: false,
      deliveryDays: 3,
      partialDay: false,
    });

    assert.equal(economics.isUnviable, true);
    assert.ok(economics.cpaBreakEven !== null && economics.cpaBreakEven > 0);
    const res = evaluateCampaignDecision({
      campaignLinkedToOffer: true,
      level: "campaign",
      analysis,
      summary,
      profile,
      economics,
      commercialConfirmed: true,
      historicalGap: false,
      mediaCurrencies: ["BRL"],
      deliveryDays: 3,
      partialDay: false,
    });
    assert.equal(res.decision, "OTIMIZAR");
    assert.match(res.priorityRule, /margem inviável/i);
  });
});
