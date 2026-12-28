import type { DiagnosticRawMetaRow, ConsolidatedCheckout, ProductFinancialProfileInput } from "@/lib/diagnostico/types";
import { DEFAULT_FINANCIAL_PROFILE, computeProductEconomics } from "@/lib/diagnostico/profiles";
import { DEFAULT_LOW_TICKET } from "@/lib/diagnostico/low-ticket";
import { computeAggregatedMetrics } from "@/lib/diagnostico/engine";
import { evaluateCampaignIntelligence } from "@/lib/diagnostico/intelligence";
import { evaluateCampaignDecision, type DecisionResult } from "@/lib/diagnostico/decision/decision-engine";
import { defaultDecisionSettings } from "@/lib/diagnostico/decision/decision-config";
import type { DecisionBudgetInput } from "@/lib/diagnostico/decision/budget-suggestion";

export function isIntelligenceDemoPreview(env: string | undefined, branch: string | undefined) {
  return env === "preview" && branch === "feat/rrbfy-intelligence";
}

export type DemoScenario =
  | "healthy"
  | "hold"
  | "small"
  | "bottleneck"
  | "bad_creative"
  | "low_connect"
  | "low_checkout"
  | "loss"
  | "no_sales"
  | "unviable_costs"
  | "cbo_vs_abo"
  | "missing_data"
  | "lifetime_budget"
  | "unknown_currency"
  | "attribution_divergence"
  | "partial_period";

export const DEMO_SCENARIO_LABELS: Record<DemoScenario, string> = {
  healthy: "1. Candidata à escala (CBO diário)",
  hold: "2. Saudável para manter",
  small: "3. Poucos dados / amostra pequena",
  bad_creative: "4. Criativo com desempenho ruim",
  low_connect: "5. Página com Connect Rate baixo",
  low_checkout: "6. Checkout com baixa conversão",
  loss: "7. Campanha com prejuízo",
  no_sales: "8. Sem vendas (limite de gasto atingido)",
  unviable_costs: "9. Custos superiores à receita",
  cbo_vs_abo: "10. Conjunto com orçamento ABO",
  missing_data: "11. Dados ausentes ou incompatíveis",
  lifetime_budget: "12. Orçamento vitalício",
  unknown_currency: "13. Moeda desconhecida",
  attribution_divergence: "14. Divergência de atribuição",
  partial_period: "15. Período incompleto (dia em andamento)",
  bottleneck: "Legado · Gargalos na página e CPA alto",
};

export function demoOffer(): ProductFinancialProfileInput {
  return {
    ...DEFAULT_FINANCIAL_PROFILE,
    productKey: "campaign:990000000010",
    productName: "Oferta ilustrativa · R$ 27,90",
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
  };
}

const ids = {
  adAccountId: "demo",
  campaignId: "990000000010",
  campaignName: "Campanha fictícia",
  adsetId: "990000000011",
  adsetName: "Conjunto fictício",
  adId: "990000000012",
  adName: "Criativo fictício",
};
const dates = ["2026-12-18", "2026-12-19", "2026-12-20"];

function makeSales(
  count: number,
  unitGross = 27.9,
  unitNet = 22,
  withBumps = false,
): ConsolidatedCheckout[] {
  return Array.from({ length: count }, (_, i) => {
    const hasBump = withBumps && i % 4 === 0; // 25% realistic order bump rate
    return {
      checkoutRootKey: `demo-${i}`,
      platform: "hotmart",
      date: dates[i % 3],
      createdAt: `${dates[i % 3]}T12:00:00Z`,
      status: "approved",
      paymentMethod: "pix",
      grossTotal: hasBump ? unitGross + 19.9 : unitGross,
      netTotal: hasBump ? unitNet + 16 : unitNet,
      itemsCount: hasBump ? 2 : 1,
      hasBumpOrUpsell: hasBump,
      bumpItemsCount: hasBump ? 1 : 0,
      mainProductName: "Oferta fictícia",
      parsedCampaignName: null,
      parsedCampaignId: ids.campaignId,
      parsedAdsetName: null,
      parsedAdsetId: ids.adsetId,
      parsedAdName: null,
      parsedAdId: ids.adId,
      hasAnyUtmOrTracking: true,
      matchedCampaignId: ids.campaignId,
      matchedAdsetId: ids.adsetId,
      matchedAdId: ids.adId,
      attributionState: "matched_entity",
    };
  });
}

export function demoIntelligence(
  baseProfile: ProductFinancialProfileInput,
  scenario: DemoScenario,
): {
  analysis: ReturnType<typeof evaluateCampaignIntelligence>;
  decision: DecisionResult;
  observed: { count: number; gross: number | null; net: number | null };
  level: "campaign" | "adset" | "ad";
} {
  let profile = baseProfile;
  let useDates = dates;
  let spendPerDay = 30;
  let impressionsPerDay = 2000;
  let reachPerDay = 1500;
  let clicksPerDay = 160;
  let outboundPerDay = 150;
  let lpvPerDay = 140;
  let icPerDay = 35;
  let video3sPerDay = 700;
  let thruplaysPerDay = 180;
  let salesCount = 15;
  let commercialConfirmed = true;
  let historicalGap = false;
  let duplicateLevel = false;
  let partialDay = false;
  let campaignLinkedToOffer = true;
  let level: "campaign" | "adset" | "ad" = "campaign";
  let currency: string | null = "BRL";
  let budget: DecisionBudgetInput = {
    objectType: "campaign",
    objectId: ids.campaignId,
    objectName: ids.campaignName,
    accountId: "9999999999",
    currency: "BRL",
    configuredStatus: "ACTIVE",
    effectiveStatus: "ACTIVE",
    dailyBudgetMinor: "10000",
  };

  switch (scenario) {
    case "healthy":
      spendPerDay = 15;
      impressionsPerDay = 2500;
      reachPerDay = 1800;
      clicksPerDay = 160;
      outboundPerDay = 150;
      lpvPerDay = 140;
      icPerDay = 36;
      video3sPerDay = 900;
      thruplaysPerDay = 250;
      salesCount = 45;
      break;
    case "hold":
      spendPerDay = 12;
      impressionsPerDay = 1500;
      reachPerDay = 1200;
      clicksPerDay = 80;
      outboundPerDay = 75;
      lpvPerDay = 70;
      icPerDay = 20;
      video3sPerDay = 500;
      thruplaysPerDay = 140;
      salesCount = 8;
      break;
    case "small":
      useDates = dates.slice(0, 1);
      spendPerDay = 5;
      impressionsPerDay = 100;
      reachPerDay = 80;
      clicksPerDay = 3;
      outboundPerDay = 3;
      lpvPerDay = 2;
      icPerDay = 0;
      video3sPerDay = 15;
      thruplaysPerDay = 2;
      salesCount = 0;
      partialDay = true;
      break;
    case "bottleneck":
      spendPerDay = 100;
      lpvPerDay = 90;
      icPerDay = 6;
      salesCount = 10;
      break;
    case "bad_creative":
      spendPerDay = 40;
      impressionsPerDay = 6000;
      clicksPerDay = 36;
      outboundPerDay = 34;
      lpvPerDay = 32;
      icPerDay = 8;
      video3sPerDay = 350;
      thruplaysPerDay = 30;
      salesCount = 2;
      break;
    case "low_connect":
      spendPerDay = 35;
      clicksPerDay = 150;
      outboundPerDay = 150;
      lpvPerDay = 80;
      icPerDay = 20;
      salesCount = 6;
      break;
    case "low_checkout":
      spendPerDay = 40;
      lpvPerDay = 140;
      icPerDay = 45;
      salesCount = 3;
      break;
    case "loss":
      spendPerDay = 120;
      salesCount = 6;
      break;
    case "no_sales":
      spendPerDay = 50;
      salesCount = 0;
      break;
    case "unviable_costs":
      profile = {
        ...baseProfile,
        netRevenuePerOrder: 15,
        additionalVariableCost: 20,
      };
      break;
    case "cbo_vs_abo":
      level = "adset";
      spendPerDay = 15;
      impressionsPerDay = 2500;
      reachPerDay = 1800;
      clicksPerDay = 160;
      outboundPerDay = 150;
      lpvPerDay = 140;
      icPerDay = 36;
      video3sPerDay = 900;
      thruplaysPerDay = 250;
      salesCount = 45;
      budget = {
        objectType: "adset",
        objectId: ids.adsetId,
        objectName: ids.adsetName,
        accountId: "9999999999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "5000",
      };
      break;
    case "missing_data":
      campaignLinkedToOffer = false;
      duplicateLevel = true;
      break;
    case "lifetime_budget":
      budget = {
        objectType: "campaign",
        objectId: ids.campaignId,
        objectName: ids.campaignName,
        accountId: "9999999999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        lifetimeBudgetMinor: "150000",
      };
      break;
    case "unknown_currency":
      currency = "INVALID";
      budget = { ...budget, currency: "INVALID" };
      break;
    case "attribution_divergence":
      commercialConfirmed = false;
      historicalGap = true;
      salesCount = 2;
      break;
    case "partial_period":
      useDates = dates.slice(0, 1);
      partialDay = true;
      salesCount = 3;
      break;
  }

  const rows: DiagnosticRawMetaRow[] = useDates.map((date) => ({
    ...ids,
    currency: currency ?? "BRL",
    date,
    spend: spendPerDay,
    impressions: impressionsPerDay,
    reach: reachPerDay,
    linkClicks: clicksPerDay,
    outboundClicks: outboundPerDay,
    landingPageViews: lpvPerDay,
    lpvMeasured: true,
    addToCart: 0,
    initiateCheckout: icPerDay,
    icMeasured: true,
    icValueAvailable: true,
    creativeFormat: "video",
    video3sViews: video3sPerDay,
    thruplays: thruplaysPerDay,
    videoPlays: Math.max(video3sPerDay, 100),
    videoP100: Math.round(thruplaysPerDay * 0.5),
  }));

  const withBumps = ["healthy", "hold", "cbo_vs_abo", "lifetime_budget"].includes(scenario);
  const sales = makeSales(salesCount, 27.9, profile.netRevenuePerOrder ?? 22, withBumps);
  const summary = computeAggregatedMetrics({ rows, exactCheckouts: sales, unattributedCheckouts: [] });
  const n = summary.exactCheckoutsApproved;
  const observed = {
    count: n,
    gross: n ? summary.exactGrossRevenue / n : null,
    net: n ? summary.exactNetRevenue / n : null,
  };
  const economics = computeProductEconomics(
    profile,
    summary.spend,
    summary.exactNetRevenue,
    n,
    observed.gross,
    observed.net,
  );
  const analysis = campaignLinkedToOffer
    ? evaluateCampaignIntelligence({
        summary,
        rows,
        checkouts: sales,
        profile,
        economics,
        commercialConfirmed,
        icTrackingConfigured: true,
        historicalGap,
        deliveryDays: rows.length,
        partialDay,
      })
    : null;

  const decision = evaluateCampaignDecision({
    campaignLinkedToOffer,
    level,
    analysis,
    summary,
    profile,
    economics,
    commercialConfirmed,
    historicalGap,
    duplicateLevel,
    mediaCurrencies: currency ? [currency] : [],
    deliveryDays: rows.length,
    partialDay,
    periodKey: partialDay ? "today" : "last_3d",
    periodLabel: partialDay ? "Hoje (parcial)" : `Últimos ${rows.length} dias`,
    cooldownHistoryConfirmed: scenario === "healthy" || scenario === "cbo_vs_abo",
    externalCooldownConfirmed: scenario === "healthy" || scenario === "cbo_vs_abo",
    budget,
    previousSnapshot:
      scenario === "healthy" || scenario === "hold" || scenario === "cbo_vs_abo"
        ? {
            label: "3 dias anteriores",
            days: rows.length,
            isComplete: true,
            timezone: "America/Sao_Paulo",
            objectId: level === "adset" ? ids.adsetId : ids.campaignId,
            currency: "BRL",
            spend: Math.round(summary.spend * 0.9),
            purchases: Math.max(1, n - 2),
            cpa: Math.round(((summary.spend * 0.9) / Math.max(1, n - 2)) * 100) / 100,
            roas: 2.1,
            profit: 120,
          }
        : null,
  });

  return { analysis, decision, observed, level };
}
