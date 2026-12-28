import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateDiagnosticReport, computeAggregatedMetrics } from "@/lib/diagnostico/engine";
import { evaluateCampaignIntelligence } from "@/lib/diagnostico/intelligence";
import { loadDashboardAdAccounts } from "@/lib/data/active-dashboard";
import { loadDecisionLiveContextReadOnly } from "@/lib/diagnostico/decision/live-budget";
import { buildBudgetSuggestion } from "@/lib/diagnostico/decision/budget-suggestion";
import { evaluateCampaignDecision } from "@/lib/diagnostico/decision/decision-engine";
import { computeComparisonRange } from "@/lib/diagnostico/decision/temporal-comparison";
import { DEFAULT_FINANCIAL_PROFILE, computeProductEconomics } from "@/lib/diagnostico/profiles";
import { DEFAULT_LOW_TICKET } from "@/lib/diagnostico/low-ticket";
import { defaultDecisionSettings } from "@/lib/diagnostico/decision/decision-config";
import type {
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  HotmartChannelHealthSummary,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";

const CAMP_ID = "12000000000100";
const ADSET_A = "12000000000101";
const ADSET_B = "12000000000102";
const AD_A = "12000000000201";
const AD_B = "12000000000202";
const ACC_EXT = "9876543210999";

const HEALTHY_HOTMART: HotmartChannelHealthSummary = {
  api: { status: "connected", message: "OK", lastSuccessAt: "2026-12-20T12:00:00Z" },
  webhook: { configured: true, status: "healthy", message: "OK", lastEventAt: "2026-12-20T12:00:00Z" },
};

function makeProfile(): ProductFinancialProfileInput {
  return {
    ...DEFAULT_FINANCIAL_PROFILE,
    id: "prof-final",
    productKey: `campaign:${CAMP_ID}`,
    productName: "Oferta Final",
    netRevenuePerOrder: 22,
    additionalVariableCost: 1,
    targetMarginPct: 20,
    benchmarks: {
      ...DEFAULT_FINANCIAL_PROFILE.benchmarks,
      lowTicket: {
        ...DEFAULT_LOW_TICKET,
        price: 27.9,
        rates: { ...DEFAULT_LOW_TICKET.rates },
        decision: defaultDecisionSettings({ noSaleSpendLimit: 100 }),
      },
    },
  };
}

function makeAdRow(params: {
  date: string;
  adsetId: string;
  adsetName: string;
  adId: string;
  spend: number;
  currency?: string;
}): DiagnosticRawMetaRow {
  return {
    adAccountId: "acc-uuid-1",
    currency: params.currency ?? "BRL",
    date: params.date,
    campaignId: CAMP_ID,
    campaignName: "Campanha Teste",
    adsetId: params.adsetId,
    adsetName: params.adsetName,
    adId: params.adId,
    adName: `Criativo ${params.adId}`,
    spend: params.spend,
    impressions: 2000,
    reach: 1500,
    linkClicks: 120,
    outboundClicks: 115,
    landingPageViews: 105,
    lpvMeasured: true,
    addToCart: 0,
    initiateCheckout: 25,
    icMeasured: true,
    icValueAvailable: true,
    creativeFormat: "video",
    video3sViews: 600,
    thruplays: 150,
    videoPlays: 800,
    videoP100: 80,
  };
}

function makeMockSupabase(opts: {
  accountRow: Record<string, unknown> | null;
  auditRows?: Array<{ created_at: string; result_status: string }>;
  onAuditFilter?: (filters: Record<string, unknown>) => void;
}): SupabaseClient {
  const filters: Record<string, unknown> = {};
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {
      select() { return chain; },
      eq(col: string, val: unknown) {
        if (table === "meta_management_audit_logs") filters[col] = val;
        return chain;
      },
      in() { return chain; },
      order() { return chain; },
      limit() {
        if (table === "meta_management_audit_logs") {
          opts.onAuditFilter?.({ ...filters });
          return Promise.resolve({ data: opts.auditRows ?? [], error: null });
        }
        return chain;
      },
      maybeSingle() {
        return Promise.resolve({ data: opts.accountRow, error: null });
      },
    };
    return chain;
  };
  return { from: builder } as unknown as SupabaseClient;
}

describe("final integration fixes (CBO/ABO isolation, 'all', attributed history, live-budget)", () => {
  it("isolates Conjunto A (R$ 15) from Conjunto B (R$ 150) — NEVER mixes R$ 165 into Conjunto A", () => {
    const rows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 5 }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 5 }),
      makeAdRow({ date: "2026-12-20", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 5 }),
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_B, adsetName: "Conjunto B", adId: AD_B, spend: 50 }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_B, adsetName: "Conjunto B", adId: AD_B, spend: 50 }),
      makeAdRow({ date: "2026-12-20", adsetId: ADSET_B, adsetName: "Conjunto B", adId: AD_B, spend: 50 }),
    ];

    const reportA = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "last_7_delivery_days",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile: makeProfile(),
      metaRows: rows,
      orders: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      icTrackingConfigured: true,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      selectedAdsetId: ADSET_A,
      isPartialDay: false,
      decisionBudget: {
        objectType: "adset",
        objectId: ADSET_A,
        objectName: "Conjunto A",
        accountId: ACC_EXT,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "5000",
      },
    });

    assert.ok(reportA.decision);
    assert.equal(reportA.decision.level, "adset");
    assert.equal(reportA.decision.analyzedObjectId, ADSET_A);
    assert.equal(reportA.decision.analyzedObjectName, "Conjunto A");
    assert.equal(reportA.decision.snapshot.spend, 15);
    assert.notEqual(reportA.decision.decision, "CONSIDERAR PAUSA"); // R$ 15 < R$ 100 limit!
  });

  it("blocks applying adset metrics to a CBO campaign budget", () => {
    const rows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 10 }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 10 }),
      makeAdRow({ date: "2026-12-20", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 10 }),
    ];

    const report = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "last_7_delivery_days",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile: makeProfile(),
      metaRows: rows,
      orders: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      icTrackingConfigured: true,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      selectedAdsetId: ADSET_A,
      isPartialDay: false,
      decisionBudget: {
        objectType: "campaign", // CBO campaign passed while viewing adset
        objectId: CAMP_ID,
        objectName: "Campanha CBO",
        accountId: ACC_EXT,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
    });

    assert.ok(report.decision);
    assert.equal(report.decision.budgetSuggestion.available, false);
  });

  it("normalizes selectedAdsetId = 'all' to campaign level", () => {
    const rows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 50 }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_B, adsetName: "Conjunto B", adId: AD_B, spend: 60 }),
    ];

    const report = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-19",
      preset: "last_7_delivery_days",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile: makeProfile(),
      metaRows: rows,
      orders: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      icTrackingConfigured: true,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      selectedAdsetId: "all",
      isPartialDay: false,
    });

    assert.ok(report.decision);
    assert.equal(report.decision.level, "campaign");
    assert.equal(report.decision.analyzedObjectId, CAMP_ID);
    assert.equal(report.decision.snapshot.spend, 110);
  });

  it("excludes other-offer orders and consolidates order bumps in previousPeriodOrders", () => {
    const curRows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "A", adId: AD_A, spend: 20 }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_A, adsetName: "A", adId: AD_A, spend: 20 }),
      makeAdRow({ date: "2026-12-20", adsetId: ADSET_A, adsetName: "A", adId: AD_A, spend: 20 }),
    ];
    const prevRows = [
      makeAdRow({ date: "2026-12-15", adsetId: ADSET_A, adsetName: "A", adId: AD_A, spend: 20 }),
      makeAdRow({ date: "2026-12-16", adsetId: ADSET_A, adsetName: "A", adId: AD_A, spend: 20 }),
      makeAdRow({ date: "2026-12-17", adsetId: ADSET_A, adsetName: "A", adId: AD_A, spend: 20 }),
    ];

    const prevOrders: DiagnosticRawOrder[] = [
      // Main order + bump in SAME campaign (must count as 1 checkout!)
      {
        id: "o1",
        externalOrderId: "HP100001C1",
        platform: "hotmart",
        productName: "Oferta Final",
        status: "approved",
        paymentMethod: "pix",
        grossAmount: 27.9,
        netAmount: 22,
        createdAt: "2026-12-16T10:00:00Z",
        utmCampaign: `camp|${CAMP_ID}`,
        utmContent: `ad|${AD_A}`,
      } as DiagnosticRawOrder,
      {
        id: "o2",
        externalOrderId: "HP100001C2",
        platform: "hotmart",
        productName: "Order Bump",
        status: "approved",
        paymentMethod: "pix",
        grossAmount: 19.9,
        netAmount: 16,
        createdAt: "2026-12-16T10:00:01Z",
        utmCampaign: `camp|${CAMP_ID}`,
        utmContent: `ad|${AD_A}`,
      } as DiagnosticRawOrder,
      // Sale from ANOTHER campaign (MUST be excluded!)
      {
        id: "o3",
        externalOrderId: "HP200002C1",
        platform: "hotmart",
        productName: "Outra Oferta",
        status: "approved",
        paymentMethod: "pix",
        grossAmount: 97,
        netAmount: 80,
        createdAt: "2026-12-16T11:00:00Z",
        utmCampaign: "other|99999999999999",
        utmContent: null,
      } as DiagnosticRawOrder,
    ];

    const report = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "last_7_delivery_days",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile: makeProfile(),
      metaRows: curRows,
      orders: [],
      previousPeriodMetaRows: prevRows,
      previousPeriodOrders: prevOrders,
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      icTrackingConfigured: true,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      isPartialDay: false,
    });

    assert.ok(report.decision);
    assert.equal(report.decision.temporalComparison.comparable, true);
    const purchasesDelta = report.decision.temporalComparison.deltas.find(
      (d) => d.metric === "Compras aprovadas",
    );
    // Only 1 consolidated checkout from this campaign (bump grouped + other campaign excluded!)
    assert.equal(purchasesDelta?.previous, 1);
  });

  it("tests live-budget.ts CBO audit lookup on parent campaign, parent account mismatch, and empty audit log honesty", async () => {
    let auditedObjectId: unknown = null;
    const supabase = makeMockSupabase({
      accountRow: {
        id: "acc-uuid-1",
        account_id: ACC_EXT,
        name: "Conta Teste",
        access_token: "tok",
        status: "active",
      },
      auditRows: [],
      onAuditFilter(f) {
        auditedObjectId = f.object_id;
      },
    });

    // 1. CBO adset -> must check audit log on parent campaign ID & return cooldownHistoryConfirmed=false when log empty
    const okRes = await loadDecisionLiveContextReadOnly({
      supabase,
      userId: "u1",
      dashboardId: "d1",
      adAccountRecordId: "acc-uuid-1",
      objectType: "adset",
      objectId: ADSET_A,
      expectedParentCampaignId: CAMP_ID,
      fetchImpl: async (url) => {
        const s = String(url);
        if (s.includes(`act_${ACC_EXT}`)) {
          return new Response(JSON.stringify({ currency: "BRL" }), { status: 200 });
        }
        if (s.includes(ADSET_A)) {
          return new Response(
            JSON.stringify({
              id: ADSET_A,
              name: "Conjunto A",
              account_id: ACC_EXT,
              status: "ACTIVE",
              effective_status: "ACTIVE",
              campaign_id: CAMP_ID,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            id: CAMP_ID,
            name: "Campanha CBO",
            account_id: ACC_EXT,
            daily_budget: "10000",
          }),
          { status: 200 },
        );
      },
    });

    assert.equal(okRes.budget?.currency, "BRL");
    assert.equal(okRes.budgetOwnerObjectId, CAMP_ID);
    assert.equal(auditedObjectId, CAMP_ID); // CBO owner checked!
    assert.equal(okRes.cooldownHistoryConfirmed, false); // Empty internal log NEVER proves no Meta UI edit!
    assert.match(okRes.externalHistoryNote, /Gerenciador de Anúncios/i);

    // 2. Parent campaign belongs to a DIFFERENT account -> MUST fail closed!
    const mismatchRes = await loadDecisionLiveContextReadOnly({
      supabase,
      userId: "u1",
      dashboardId: "d1",
      adAccountRecordId: "acc-uuid-1",
      objectType: "adset",
      objectId: ADSET_A,
      expectedParentCampaignId: CAMP_ID,
      fetchImpl: async (url) => {
        const s = String(url);
        if (s.includes(`act_${ACC_EXT}`)) {
          return new Response(JSON.stringify({ currency: "BRL" }), { status: 200 });
        }
        if (s.includes(ADSET_A)) {
          return new Response(
            JSON.stringify({
              id: ADSET_A,
              name: "Conjunto A",
              account_id: ACC_EXT,
              status: "ACTIVE",
              effective_status: "ACTIVE",
              campaign_id: CAMP_ID,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            id: CAMP_ID,
            name: "Foreign Camp",
            account_id: "11111111111111", // mismatch!
            daily_budget: "10000",
          }),
          { status: 200 },
        );
      },
    });

    assert.equal(mismatchRes.budget, null);
    assert.match(mismatchRes.warning ?? "", /mesma conta/i);
  });

  it("blocks CBO campaign budget reduction/increase suggestion when analyzing an individual adset", () => {
    // Direct buildBudgetSuggestion check: adset inside CBO campaign (R$ 100/day)
    const direct = buildBudgetSuggestion({
      budget: {
        objectType: "adset",
        objectId: ADSET_A,
        objectName: "Conjunto A",
        accountId: ACC_EXT,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        parentCampaign: {
          id: CAMP_ID,
          name: "Campanha CBO",
          dailyBudgetMinor: "10000", // R$ 100,00
        },
      },
      action: "decrease",
      adjustmentPct: 25, // must NEVER suggest R$ 75,00!
      expectedCurrency: "BRL",
    });

    assert.equal(direct.available, false);
    assert.equal(direct.strategy, "CBO");
    assert.equal(direct.targetLevel, "campaign");
    assert.equal(direct.currentBudgetMajor, 100);
    assert.equal(direct.suggestedBudgetMajor, null);
    assert.match(direct.reason, /campanha inteira/i);

    // Integrated evaluateDiagnosticReport check
    const profile = makeProfile();
    const rows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 15, currency: "BRL" }),
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_B, adsetName: "Conjunto B", adId: AD_B, spend: 150, currency: "BRL" }),
    ];
    const report = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-18",
      preset: "custom",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile,
      metaRows: rows,
      orders: [],
      telemetryEvents: [],
      experiments: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      selectedAdsetId: ADSET_A,
      isPartialDay: false,
      timezone: "America/Sao_Paulo",
      decisionBudget: {
        objectType: "adset",
        objectId: ADSET_A,
        objectName: "Conjunto A",
        accountId: ACC_EXT,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        parentCampaign: {
          id: CAMP_ID,
          name: "Campanha CBO",
          dailyBudgetMinor: "10000",
        },
      },
    });

    assert.equal(report.decision?.level, "adset");
    assert.equal(report.decision?.budgetSuggestion.available, false);
    assert.equal(report.decision?.budgetSuggestion.suggestedBudgetMajor, null);
  });

  it("blocks conclusive financial recommendations when all currency fields are null or empty", () => {
    const profile = makeProfile();
    const row = makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 25 });
    row.currency = undefined;
    const summary = computeAggregatedMetrics({ rows: [row], exactCheckouts: [], unattributedCheckouts: [] });
    const economics = computeProductEconomics(profile, summary.spend, 0, 0, null, null);
    const analysis = evaluateCampaignIntelligence({
      summary,
      rows: [row],
      checkouts: [],
      profile,
      economics,
      commercialConfirmed: true,
      icTrackingConfigured: true,
      historicalGap: false,
      deliveryDays: 1,
      partialDay: false,
    });

    const res = evaluateCampaignDecision({
      campaignLinkedToOffer: true,
      level: "campaign",
      objectId: CAMP_ID,
      analysis,
      summary,
      profile,
      economics,
      commercialConfirmed: true,
      historicalGap: false,
      mediaCurrencies: [],
      deliveryDays: 1,
      partialDay: false,
      budget: null,
    });

    assert.equal(res.decision, "DADOS INSUFICIENTES");
    assert.match(res.priorityRule, /moeda/i);
  });

  it("does not mark cooldown satisfied from an old internal RRBfy log alone, but enforces active cooldown on recent internal edits", () => {
    const profile = makeProfile();
    const rows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 15, currency: "BRL" }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 15, currency: "BRL" }),
      makeAdRow({ date: "2026-12-20", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 15, currency: "BRL" }),
    ];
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

    // Old internal edit (72h ago vs 48h cooldown) WITHOUT external Meta confirmation -> MUST be unknown!
    const oldInternal = evaluateCampaignDecision({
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
      nowIso: "2026-12-21T12:00:00Z",
      lastBudgetChangeAt: "2026-12-18T12:00:00Z",
      cooldownHistoryConfirmed: true,
      externalCooldownConfirmed: false,
    });
    assert.equal(oldInternal.cooldownStatus, "unknown");
    assert.match(oldInternal.cooldownReason, /Gerenciador de Anúncios/i);

    // Recent internal edit (10h ago vs 48h cooldown) -> MUST still actively block!
    const recentInternal = evaluateCampaignDecision({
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
      lastBudgetChangeAt: "2026-12-21T00:00:00Z",
      cooldownHistoryConfirmed: false,
      externalCooldownConfirmed: false,
    });
    assert.equal(recentInternal.cooldownStatus, "active");
  });

  it("uses comparisonWindowDays to compute historical comparison range independently from selected duration", () => {
    const r7 = computeComparisonRange("2026-12-18", "2026-12-20", 7);
    assert.equal(r7.durationDays, 3);
    assert.equal(r7.windowDays, 7);
    assert.equal(r7.prevUntil, "2026-12-17");
    assert.equal(r7.prevSince, "2026-12-11");

    const r14 = computeComparisonRange("2026-12-18", "2026-12-20", 14);
    assert.equal(r14.windowDays, 14);
    assert.equal(r14.prevUntil, "2026-12-17");
    assert.equal(r14.prevSince, "2026-12-04");
  });

  it("loadDashboardAdAccounts selects and returns official currency without BRL fallback", async () => {
    const makeAccClient = (rows: Record<string, unknown>[], failCurrencyCol = false): SupabaseClient => {
      return {
        from() {
          let selected = "";
          const chain: Record<string, unknown> = {
            select(cols: string) {
              selected = cols;
              return chain;
            },
            order() {
              if (failCurrencyCol && selected.includes("currency")) {
                return Promise.resolve({
                  data: null,
                  error: { code: "42703", message: "column currency does not exist" },
                });
              }
              return Promise.resolve({ data: rows, error: null });
            },
          };
          return chain;
        },
      } as unknown as SupabaseClient;
    };

    // Valid USD currency preserved; never overwritten with BRL
    const usdRes = await loadDashboardAdAccounts(
      makeAccClient([
        {
          id: "acc-usd",
          name: "Meta USD",
          platform: "meta",
          account_id: "1234567890",
          status: "active",
          selected: true,
          dashboard_id: "d1",
          currency: "usd",
        },
      ]),
      "d1",
      true,
    );
    assert.equal(usdRes.accounts.length, 1);
    assert.equal(usdRes.accounts[0]?.currency, "USD");

    // Missing/null currency stays null (NEVER hardcoded BRL)
    const nullRes = await loadDashboardAdAccounts(
      makeAccClient([
        {
          id: "acc-null",
          name: "Meta Null",
          platform: "meta",
          account_id: "1234567891",
          status: "active",
          selected: true,
          dashboard_id: "d1",
          currency: null,
        },
      ]),
      "d1",
      true,
    );
    assert.equal(nullRes.accounts[0]?.currency, null);

    // Graceful fallback when currency column is missing in DB -> currency is null
    const fallbackRes = await loadDashboardAdAccounts(
      makeAccClient(
        [
          {
            id: "acc-legacy",
            name: "Meta Legacy",
            platform: "meta",
            account_id: "1234567892",
            status: "active",
            selected: true,
            dashboard_id: "d1",
          },
        ],
        true,
      ),
      "d1",
      true,
    );
    assert.equal(fallbackRes.accounts.length, 1);
    assert.equal(fallbackRes.accounts[0]?.currency, null);
  });

  it("separates Histórico equal-duration window from Decision Engine comparisonWindowDays and blocks 3d vs 7d", () => {
    const profile = makeProfile();
    const curRows = [
      makeAdRow({ date: "2026-12-18", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 20, currency: "BRL" }),
      makeAdRow({ date: "2026-12-19", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 20, currency: "BRL" }),
      makeAdRow({ date: "2026-12-20", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 20, currency: "BRL" }),
    ];
    // Decision Engine receives a 7-day range even though only 3 days have delivery rows
    const decisionPrev7dRows = [
      makeAdRow({ date: "2026-12-11", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 18, currency: "BRL" }),
      makeAdRow({ date: "2026-12-14", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 18, currency: "BRL" }),
      makeAdRow({ date: "2026-12-17", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 18, currency: "BRL" }),
    ];
    // Histórico tab receives strictly equal-duration 3-day rows
    const histPrev3dRows = [
      makeAdRow({ date: "2026-12-15", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 19, currency: "BRL" }),
      makeAdRow({ date: "2026-12-16", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 19, currency: "BRL" }),
      makeAdRow({ date: "2026-12-17", adsetId: ADSET_A, adsetName: "Conjunto A", adId: AD_A, spend: 19, currency: "BRL" }),
    ];

    const reportMismatch = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "custom",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile,
      metaRows: curRows,
      orders: [],
      telemetryEvents: [],
      experiments: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      previousPeriodMetaRows: histPrev3dRows,
      previousPeriodOrders: [],
      decisionPreviousPeriodMetaRows: decisionPrev7dRows,
      decisionPreviousPeriodOrders: [],
      decisionPreviousPeriodRange: { since: "2026-12-11", until: "2026-12-17" },
      isPartialDay: false,
      timezone: "America/Sao_Paulo",
    });

    assert.equal(reportMismatch.decision?.temporalComparison.comparable, false);
    assert.match(
      reportMismatch.decision?.temporalComparison.reasonIfUnavailable ?? "",
      /3 dias vs\. 7 dias/i,
    );

    // Equal 3d vs 3d comparison IS comparable
    const reportEqual = evaluateDiagnosticReport({
      since: "2026-12-18",
      until: "2026-12-20",
      preset: "custom",
      dashboardId: "d1",
      dashboardName: "Dash 1",
      attributionView: "exact_utm",
      profile,
      metaRows: curRows,
      orders: [],
      telemetryEvents: [],
      experiments: [],
      hotmartHealth: HEALTHY_HOTMART,
      activeAdAccountsCount: 1,
      commercialIntegrationHealthy: true,
      selectedCampaignId: CAMP_ID,
      previousPeriodMetaRows: histPrev3dRows,
      previousPeriodOrders: [],
      decisionPreviousPeriodMetaRows: histPrev3dRows,
      decisionPreviousPeriodOrders: [],
      decisionPreviousPeriodRange: { since: "2026-12-15", until: "2026-12-17" },
      isPartialDay: false,
      timezone: "America/Sao_Paulo",
    });

    assert.equal(reportEqual.decision?.temporalComparison.comparable, true);
  });
});
