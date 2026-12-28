import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  defaultDecisionSettings,
  validDecisionSettings,
} from "@/lib/diagnostico/decision/decision-config";
import { buildBudgetSuggestion } from "@/lib/diagnostico/decision/budget-suggestion";
import { buildTemporalComparison } from "@/lib/diagnostico/decision/temporal-comparison";
import {
  DEMO_SCENARIO_LABELS,
  demoIntelligence,
  demoOffer,
  type DemoScenario,
} from "@/lib/homologacao/intelligence-demo";

const ROOT = process.cwd();

describe("decision settings validation", () => {
  it("validates default and custom settings and rejects unsafe ranges", () => {
    const def = defaultDecisionSettings();
    assert.equal(validDecisionSettings(def), true);
    assert.equal(validDecisionSettings({ ...def, scaleIncreasePct: 0 }), false);
    assert.equal(validDecisionSettings({ ...def, reduceDecreasePct: 95 }), false);
    assert.equal(validDecisionSettings({ ...def, minSalesToScale: 1.5 }), false);
    assert.equal(validDecisionSettings({ ...def, comparisonWindowDays: 5 }), false);
    assert.equal(validDecisionSettings({ ...def, maxTolerableCpa: 12.5 }), true);
    assert.equal(validDecisionSettings({ ...def, maxTolerableCpa: -1 }), false);
  });
});

describe("CBO/ABO, lifetime, and unknown currency budget suggestions", () => {
  it("suggests +20% on CBO daily campaign budget", () => {
    const res = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: "123",
        objectName: "Camp CBO",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
      action: "increase",
      adjustmentPct: 20,
    });
    assert.equal(res.available, true);
    assert.equal(res.strategy, "CBO");
    assert.equal(res.budgetPeriod, "daily");
    assert.equal(res.targetLevel, "campaign");
    assert.equal(res.currentBudgetMajor, 100);
    assert.equal(res.suggestedBudgetMajor, 120);
    assert.equal(res.absDiff, 20);
    assert.equal(res.pctDiff, 20);
  });

  it("suggests -25% on ABO daily adset budget", () => {
    const res = buildBudgetSuggestion({
      budget: {
        objectType: "adset",
        objectId: "456",
        objectName: "Conjunto ABO",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "8000",
      },
      action: "decrease",
      adjustmentPct: 25,
    });
    assert.equal(res.available, true);
    assert.equal(res.strategy, "ABO");
    assert.equal(res.targetLevel, "adset");
    assert.equal(res.suggestedBudgetMajor, 60);
    assert.equal(res.absDiff, -20);
  });

  it("blocks automatic percentage suggestions on lifetime budgets", () => {
    const res = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: "123",
        objectName: "Lifetime",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        lifetimeBudgetMinor: "150000",
      },
      action: "increase",
      adjustmentPct: 20,
    });
    assert.equal(res.available, false);
    assert.equal(res.budgetPeriod, "lifetime");
    assert.equal(res.suggestedBudgetMajor, null);
  });

  it("blocks monetary suggestions when currency is unknown or missing", () => {
    const res = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: "123",
        objectName: "NoCurrency",
        accountId: "999",
        currency: null,
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
      action: "increase",
      adjustmentPct: 20,
    });
    assert.equal(res.available, false);
    assert.equal(res.suggestedBudgetMajor, null);
  });

  it("respects budget change cooldown without altering current value", () => {
    const res = buildBudgetSuggestion({
      budget: {
        objectType: "campaign",
        objectId: "123",
        objectName: "Cooldown",
        accountId: "999",
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
        dailyBudgetMinor: "10000",
      },
      action: "increase",
      adjustmentPct: 20,
      cooldownActive: true,
      cooldownHours: 48,
    });
    assert.equal(res.available, true);
    assert.equal(res.suggestedBudgetMajor, 100);
    assert.equal(res.absDiff, 0);
  });
});

describe("temporal comparison safety", () => {
  const base = {
    label: "Últimos 7 dias",
    days: 7,
    isComplete: true,
    timezone: "America/Sao_Paulo",
    spend: 700,
    purchases: 20,
    cpa: 35,
    roas: 2.0,
    profit: 300,
  };

  it("computes deltas for equivalent windows", () => {
    const res = buildTemporalComparison({
      periodKey: "last_7d",
      current: base,
      previous: { ...base, label: "7 dias anteriores", spend: 500, purchases: 10, cpa: 50, roas: 1.5, profit: 150 },
    });
    assert.equal(res.comparable, true);
    const spendDelta = res.deltas.find((d) => d.metric === "Investimento");
    assert.equal(spendDelta?.pctDiff, 40);
  });

  it("refuses incompatible durations and missing history", () => {
    const incompat = buildTemporalComparison({
      current: base,
      previous: { ...base, days: 3, label: "3 dias" },
    });
    assert.equal(incompat.comparable, false);
    assert.match(incompat.reasonIfUnavailable ?? "", /incompatíveis/i);

    const missing = buildTemporalComparison({ current: base, previous: null });
    assert.equal(missing.comparable, false);
    assert.equal(missing.deltas.length, 0);
  });

  it("flags partial periods with attribution lag warning", () => {
    const partial = buildTemporalComparison({
      periodKey: "today",
      current: { ...base, days: 1, isComplete: false, label: "Hoje" },
    });
    assert.equal(partial.isPartialPeriod, true);
    assert.ok(partial.attributionLagWarning);
  });
});

describe("decision engine scenarios via homologation demo (real engine, no mocks)", () => {
  const profile = demoOffer();

  it("produces all expected decisions across the 15 homologation scenarios", () => {
    const scale = demoIntelligence(profile, "healthy");
    assert.equal(scale.decision.decision, "ESCALAR");
    assert.equal(scale.decision.budgetSuggestion.strategy, "CBO");
    assert.equal(scale.decision.budgetSuggestion.suggestedBudgetMajor, 120);

    const hold = demoIntelligence(profile, "hold");
    assert.ok(["MANTER", "OTIMIZAR"].includes(hold.decision.decision));

    const small = demoIntelligence(profile, "small");
    assert.equal(small.decision.decision, "AGUARDAR DADOS");
    assert.equal(small.decision.snapshot.cpa, null); // never 0!

    const badCreative = demoIntelligence(profile, "bad_creative");
    assert.equal(badCreative.decision.decision, "OTIMIZAR");
    assert.equal(badCreative.decision.primaryBottleneck?.dimension, "criativo_trafego");

    const lowConnect = demoIntelligence(profile, "low_connect");
    assert.equal(lowConnect.decision.decision, "OTIMIZAR");
    assert.equal(lowConnect.decision.primaryBottleneck?.dimension, "pagina");

    const lowCheckout = demoIntelligence(profile, "low_checkout");
    assert.ok(["OTIMIZAR", "CONSIDERAR PAUSA"].includes(lowCheckout.decision.decision));

    const loss = demoIntelligence(profile, "loss");
    assert.equal(loss.decision.decision, "CONSIDERAR PAUSA");

    const noSales = demoIntelligence(profile, "no_sales");
    assert.equal(noSales.decision.decision, "CONSIDERAR PAUSA");
    assert.equal(noSales.decision.snapshot.cpa, null); // never 0!

    const unviable = demoIntelligence(profile, "unviable_costs");
    assert.equal(unviable.decision.decision, "CONSIDERAR PAUSA");
    assert.equal(unviable.decision.confidence, "alta");

    const abo = demoIntelligence(profile, "cbo_vs_abo");
    assert.equal(abo.decision.decision, "ESCALAR");
    assert.equal(abo.decision.budgetSuggestion.strategy, "ABO");
    assert.equal(abo.decision.budgetSuggestion.targetLevel, "adset");

    const missing = demoIntelligence(profile, "missing_data");
    assert.equal(missing.decision.decision, "DADOS INSUFICIENTES");

    const lifetime = demoIntelligence(profile, "lifetime_budget");
    assert.equal(lifetime.decision.budgetSuggestion.budgetPeriod, "lifetime");
    assert.equal(lifetime.decision.budgetSuggestion.available, false);

    const unknownCur = demoIntelligence(profile, "unknown_currency");
    assert.equal(unknownCur.decision.decision, "DADOS INSUFICIENTES");

    const attrDiv = demoIntelligence(profile, "attribution_divergence");
    assert.equal(attrDiv.decision.decision, "DADOS INSUFICIENTES");

    const partial = demoIntelligence(profile, "partial_period");
    assert.equal(partial.decision.decision, "AGUARDAR DADOS");
    assert.equal(partial.decision.temporalComparison.isPartialPeriod, true);

    // Every registered demo scenario executes cleanly without throwing
    for (const key of Object.keys(DEMO_SCENARIO_LABELS) as DemoScenario[]) {
      const r = demoIntelligence(profile, key);
      assert.ok(r.decision.decision);
      assert.ok(r.decision.rationale.length > 0);
    }
  });

  it("contains zero Meta Graph API mutations inside decision modules", () => {
    const dir = path.join(ROOT, "src/lib/diagnostico/decision");
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.endsWith(".ts")) continue;
      const src = fs.readFileSync(path.join(dir, entry), "utf8");
      assert.doesNotMatch(src, /method:\s*["'](POST|PUT|PATCH|DELETE)["']/i);
      if (entry !== "live-budget.ts") {
        assert.doesNotMatch(src, /graph\.facebook\.com/i);
      } else {
        assert.match(src, /method:\s*["']GET["']/i);
      }
    }
  });
});
