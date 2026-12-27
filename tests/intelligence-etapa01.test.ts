import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeObservedCpa,
  computeObservedOrderMetrics,
  computeOfferFinancials,
  createDefaultOfferConfig,
  DEFAULT_BASELINE_PARAMS,
  DEFAULT_METRIC_THRESHOLDS,
  sanitizeOfferInput,
} from "@/lib/intelligence/calculations";
import {
  classifyMetricValue,
  getMetricDefinition,
  METRIC_CATALOG,
} from "@/lib/intelligence/metric-catalog";

const ROOT = process.cwd();

describe("financial intelligence formulas", () => {
  it("calculates gross, net before ads, break-even CPA/ROAS, and desired margin CPA/ROAS accurately", () => {
    const cfg = createDefaultOfferConfig({
      mainPrice: 27.9,
      estimatedAvgTicket: 40,
      netPercent: 100,
      revenueIsAlreadyNet: false,
      platformFeePercent: 10,
      platformFeeFixed: 1,
      taxPercent: 5,
      otherCostPerSale: 0,
      desiredMarginPercent: 20,
    });
    const res = computeOfferFinancials(cfg);
    // Gross = 40; Platform = 4 + 1 = 5; Tax = 2 -> Net = 33
    assert.equal(res.grossAvgTicket, 40);
    assert.equal(res.netRevenueBeforeAds, 33);
    assert.equal(res.cpaBreakEven, 33);
    // Desired profit = 40 * 20% = 8 -> CPA max margin = 33 - 8 = 25
    assert.equal(res.cpaMaxForMargin, 25);
    // ROAS break-even = 40 / 33 = 1.21
    assert.equal(res.roasBreakEven, 1.21);
    // ROAS desired margin = 40 / 25 = 1.60
    assert.equal(res.roasForDesiredMargin, 1.6);
    assert.equal(res.isViable, true);
    // Generic baseline 35% of 40 = 14 < 25 -> financial viability selects min(14, 25) = 14
    assert.equal(res.baseline.cpaIdeal, 14);
    assert.equal(res.cpaIdealReference, 14);
    assert.equal(res.cpaIdealSource, "financial_viability");
  });

  it("avoids double deduction when revenueIsAlreadyNet is true", () => {
    const cfg = createDefaultOfferConfig({
      estimatedAvgTicket: 50,
      netPercent: 100,
      revenueIsAlreadyNet: true,
      platformFeePercent: 10,
      platformFeeFixed: 1,
      taxPercent: 6,
      otherCostPerSale: 2,
      desiredMarginPercent: 20,
    });
    const res = computeOfferFinancials(cfg);
    assert.equal(res.deductionsBreakdown.avoidedDoubleDeduction, true);
    assert.equal(res.deductionsBreakdown.platformFee, 0);
    assert.equal(res.deductionsBreakdown.taxes, 0);
    assert.equal(res.netRevenueBeforeAds, 48);
  });

  it("prioritizes financial viability over generic 35% rule when margin is tight", () => {
    const cfg = createDefaultOfferConfig({
      estimatedAvgTicket: 30,
      netPercent: 100,
      revenueIsAlreadyNet: false,
      platformFeePercent: 40,
      platformFeeFixed: 2,
      taxPercent: 10,
      otherCostPerSale: 0,
      desiredMarginPercent: 20,
    });
    const res = computeOfferFinancials(cfg);
    // Net = 30 - 14 - 3 = 13; Profit target = 6 -> CPA max margin = 7
    // Generic 35% = 10.50 > 7 -> must prioritize 7
    assert.equal(res.cpaMaxForMargin, 7);
    assert.equal(res.baseline.cpaIdeal, 10.5);
    assert.equal(res.cpaIdealReference, 7);
    assert.equal(res.cpaIdealSource, "financial_viability");
    assert.ok(res.viabilityWarnings.some((w) => /prioridade/i.test(w)));
  });

  it("handles costs >= revenue and unviable target margins cleanly without dividing by zero", () => {
    const cfg = createDefaultOfferConfig({
      estimatedAvgTicket: 20,
      platformFeePercent: 50,
      platformFeeFixed: 12,
      desiredMarginPercent: 25,
    });
    const res = computeOfferFinancials(cfg);
    assert.equal(res.isViable, false);
    assert.equal(res.cpaBreakEven, null);
    assert.equal(res.cpaMaxForMargin, null);
    assert.equal(res.roasBreakEven, null);
    assert.equal(res.roasForDesiredMargin, null);
    assert.ok(res.viabilityWarnings.length > 0);
  });

  it("never returns CPA = 0 when there are no purchases", () => {
    assert.equal(computeObservedCpa(100, 0), null);
    assert.equal(computeObservedCpa(0, 0), null);
    assert.equal(computeObservedCpa(100, null), null);
    assert.equal(computeObservedCpa(100, 4), 25);
  });
});

describe("Low Ticket baseline calculator and defaults", () => {
  it("computes all initial default reference ratios accurately", () => {
    const cfg = createDefaultOfferConfig({ estimatedAvgTicket: 100 });
    const res = computeOfferFinancials(cfg);
    assert.deepEqual(cfg.baselineParams, DEFAULT_BASELINE_PARAMS);
    assert.equal(res.baseline.cpvMax, 5);
    assert.equal(res.baseline.cpiMax, 25);
    assert.equal(res.baseline.cpaIdeal, 35);
    assert.equal(res.baseline.cpaAcceptable, 50);
    assert.equal(res.baseline.cpaAttention, 65);
    assert.equal(res.baseline.referenceAdsetBudget, 45);
  });
});

describe("metric classification boundaries", () => {
  const cfg = createDefaultOfferConfig({ estimatedAvgTicket: 100 });

  it("classifies CPM, CPV, Connect Rate, Page->IC, Page->Purchase, Checkout Conv, and Order Bump", () => {
    assert.equal(classifyMetricValue("cpm", 24.99, cfg), "healthy");
    assert.equal(classifyMetricValue("cpm", 25, cfg), "attention");
    assert.equal(classifyMetricValue("cpm", 50, cfg), "attention");
    assert.equal(classifyMetricValue("cpm", 50.01, cfg), "critical");

    assert.equal(classifyMetricValue("cpv", 4.9, cfg), "healthy");
    assert.equal(classifyMetricValue("cpv", 5, cfg), "attention");
    assert.equal(classifyMetricValue("cpv", 8, cfg), "attention");
    assert.equal(classifyMetricValue("cpv", 8.1, cfg), "critical");

    assert.equal(classifyMetricValue("connect_rate", 91, cfg), "healthy");
    assert.equal(classifyMetricValue("connect_rate", 85, cfg), "attention");
    assert.equal(classifyMetricValue("connect_rate", 79, cfg), "critical");

    assert.equal(classifyMetricValue("ic_rate", 21, cfg), "healthy");
    assert.equal(classifyMetricValue("ic_rate", 15, cfg), "attention");
    assert.equal(classifyMetricValue("ic_rate", 7, cfg), "critical");

    assert.equal(classifyMetricValue("page_conversion", 11, cfg), "healthy");
    assert.equal(classifyMetricValue("page_conversion", 5, cfg), "attention");
    assert.equal(classifyMetricValue("page_conversion", 2, cfg), "critical");

    assert.equal(classifyMetricValue("checkout_conversion", 36, cfg), "healthy");
    assert.equal(classifyMetricValue("checkout_conversion", 20, cfg), "attention");
    assert.equal(classifyMetricValue("checkout_conversion", 9, cfg), "critical");

    assert.equal(classifyMetricValue("order_bump_conversion", 25, cfg), "healthy");
    assert.equal(classifyMetricValue("order_bump_conversion", 15, cfg), "attention");
    assert.equal(classifyMetricValue("order_bump_conversion", 8, cfg), "critical");
  });

  it("classifies ROAS including the configurable 1.2x–1.4x gap", () => {
    assert.equal(classifyMetricValue("roas", 1.85, cfg), "healthy");
    assert.equal(classifyMetricValue("roas", 1.5, cfg), "attention");
    assert.equal(classifyMetricValue("roas", 1.19, cfg), "critical");
    // Default gap 1.2 <= roas < 1.4 is explicitly "undefined"
    assert.equal(classifyMetricValue("roas", 1.2, cfg), "undefined");
    assert.equal(classifyMetricValue("roas", 1.35, cfg), "undefined");
    // When user configures the gap, classifier obeys it
    const custom = createDefaultOfferConfig({
      thresholds: { ...DEFAULT_METRIC_THRESHOLDS, roasGapClassification: "critical" },
    });
    assert.equal(classifyMetricValue("roas", 1.3, custom), "critical");
  });

  it("returns undefined for null/NaN/Infinity values", () => {
    assert.equal(classifyMetricValue("cpm", null, cfg), "undefined");
    assert.equal(classifyMetricValue("roas", Number.NaN, cfg), "undefined");
    assert.equal(classifyMetricValue("roas", Number.POSITIVE_INFINITY, cfg), "undefined");
  });
});

describe("observed sales aggregation", () => {
  it("groups order bumps under root checkout, tracks refunds, and handles empty lists", () => {
    const empty = computeObservedOrderMetrics([], 5);
    assert.equal(empty.approvedOrdersCount, 0);
    assert.equal(empty.observedGrossAvgTicket, null);
    assert.equal(empty.hasSufficientData, false);

    const obs = computeObservedOrderMetrics(
      [
        { external_order_id: "HP1001001C1", platform: "hotmart", status: "approved", gross_amount: 27.9, net_amount: 24.0 },
        { external_order_id: "HP1001001C2", platform: "hotmart", status: "approved", gross_amount: 19.9, net_amount: 17.0 },
        { external_order_id: "HP1002002C1", platform: "hotmart", status: "approved", gross_amount: 27.9, net_amount: 24.0 },
        { external_order_id: "HP1003003C1", platform: "hotmart", status: "refunded", gross_amount: 27.9, net_amount: 24.0 },
      ],
      2,
    );
    assert.equal(obs.approvedOrdersCount, 2);
    assert.equal(obs.approvedItemsCount, 3);
    assert.equal(obs.bumpItemsCount, 1);
    assert.equal(obs.refundedOrdersCount, 1);
    assert.equal(obs.observedGrossAvgTicket, 37.85);
    assert.equal(obs.observedNetAvgTicket, 32.5);
    assert.equal(obs.observedOrderBumpRate, 50);
    assert.equal(obs.hasSufficientData, true);
  });

  it("falls back to manual ticket when observed data volume is below minimum", () => {
    const cfg = createDefaultOfferConfig({
      dataSource: "observed",
      estimatedAvgTicket: 42,
      minDataPurchases: 5,
    });
    const obs = computeObservedOrderMetrics(
      [{ external_order_id: "HP1", status: "approved", gross_amount: 27.9, net_amount: 24 }],
      5,
    );
    const res = computeOfferFinancials(cfg, obs);
    assert.equal(res.ticketSourceUsed, "manual");
    assert.equal(res.grossAvgTicket, 42);
    assert.ok(res.viabilityWarnings.some((w) => /volume mínimo/i.test(w)));
  });
});

describe("metric catalog and data isolation guards", () => {
  it("contains all required Low Ticket metrics with Meta vs RRBfy origin clarity", () => {
    const requiredIds = [
      "cpm",
      "ctr_link",
      "cpc_link",
      "reach",
      "frequency",
      "cpv",
      "connect_rate",
      "ic",
      "cpi",
      "ic_rate",
      "cpa",
      "checkout_conversion",
      "page_conversion",
      "order_bump_conversion",
      "avg_ticket",
      "roas",
      "roi",
      "margin",
      "approval_rate",
      "hook_rate_3s",
      "hold_rate_thruplay",
    ];
    for (const id of requiredIds) {
      assert.ok(getMetricDefinition(id), `Missing catalog metric: ${id}`);
    }
    assert.ok(METRIC_CATALOG.length >= requiredIds.length);
    assert.match(getMetricDefinition("cpv")!.sourceNote, /LPV/i);
  });

  it("sanitizes unsafe offer payloads cleanly", () => {
    const clean = sanitizeOfferInput({
      offerName: "  Oferta Teste  ",
      currency: "usd",
      mainPrice: -10,
      netPercent: 150,
      desiredMarginPercent: 120,
    });
    assert.equal(clean.offerName, "Oferta Teste");
    assert.equal(clean.currency, "USD");
    assert.equal(clean.mainPrice, 0);
    assert.equal(clean.netPercent, 100);
    assert.equal(clean.desiredMarginPercent, 99.9);
  });

  it("isolates intelligence_offers via RLS and server scoping", () => {
    const mig = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/017_intelligence_offers.sql"),
      "utf8",
    );
    assert.match(mig, /enable row level security/i);
    assert.match(mig, /auth\.uid\(\) = user_id/i);
    assert.match(mig, /revoke all on public\.intelligence_offers from anon/i);

    const route = fs.readFileSync(
      path.join(ROOT, "src/app/api/intelligence/offers/route.ts"),
      "utf8",
    );
    assert.match(route, /resolveActiveDashboard/);
    assert.match(route, /verifyAdAccountOwnership/);
    assert.match(route, /eq\("user_id", user\.id\)/);
    assert.match(route, /eq\("dashboard_id", dashboardId\)/);
  });
});
