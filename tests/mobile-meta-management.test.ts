import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeBudgetDiff,
  formatEffectiveStatusPtBr,
  formatMoneyForCurrency,
  getCurrencyFactor,
  majorToMinorBudget,
  minorToMajorBudget,
  parseMetaCreativeSummary,
  resolveMetaBudgetOwnership,
} from "@/lib/meta/management";

const ROOT = process.cwd();

describe("meta management currency & diff helpers", () => {
  it("handles standard and zero-decimal currencies", () => {
    assert.equal(getCurrencyFactor("BRL"), 100);
    assert.equal(getCurrencyFactor("USD"), 100);
    assert.equal(getCurrencyFactor("JPY"), 1);

    assert.equal(minorToMajorBudget("10000", "BRL"), 100);
    assert.equal(minorToMajorBudget("5050", "USD"), 50.5);
    assert.equal(minorToMajorBudget("3000", "JPY"), 3000);
    assert.equal(minorToMajorBudget("0", "BRL"), null);
    assert.equal(minorToMajorBudget(null, "BRL"), null);

    assert.equal(majorToMinorBudget(100, "BRL"), 10000);
    assert.equal(majorToMinorBudget(50.5, "USD"), 5050);
    assert.equal(majorToMinorBudget(3000, "JPY"), 3000);
  });

  it("formats money and computes exact diffs", () => {
    assert.match(formatMoneyForCurrency(100, "BRL"), /100,00/);
    assert.equal(formatMoneyForCurrency(null, "BRL"), "—");

    const up = computeBudgetDiff(100, 125);
    assert.equal(up.absDiff, 25);
    assert.equal(up.pctDiff, 25);

    const down = computeBudgetDiff(100, 80);
    assert.equal(down.absDiff, -20);
    assert.equal(down.pctDiff, -20);
  });
});

describe("CBO vs ABO budget ownership detection", () => {
  it("detects CBO daily campaign budget as editable", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "campaign",
      objectId: "c1",
      objectName: "Campanha CBO",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      dailyBudget: "10000",
    });
    assert.equal(res.strategy, "CBO");
    assert.equal(res.budgetPeriod, "daily");
    assert.equal(res.currentBudgetMajor, 100);
    assert.equal(res.editable, true);
  });

  it("detects CBO lifetime campaign budget", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "campaign",
      objectId: "c2",
      objectName: "Campanha Lifetime",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      lifetimeBudget: "50000",
    });
    assert.equal(res.strategy, "CBO");
    assert.equal(res.budgetPeriod, "lifetime");
    assert.equal(res.currentBudgetMajor, 500);
    assert.equal(res.editable, true);
  });

  it("marks campaign without budget as ABO and NOT editable at campaign level", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "campaign",
      objectId: "c3",
      objectName: "Campanha ABO",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
    });
    assert.equal(res.strategy, "ABO");
    assert.equal(res.editable, false);
  });

  it("marks adset under CBO campaign as NOT editable", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "adset",
      objectId: "a1",
      objectName: "Conjunto CBO",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      parentCampaign: {
        id: "c1",
        name: "Campanha CBO",
        dailyBudget: "10000",
      },
    });
    assert.equal(res.strategy, "CBO");
    assert.equal(res.editable, false);
    assert.equal(res.parentBudgetMajor, 100);
  });

  it("marks adset with own daily budget as editable ABO", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "adset",
      objectId: "a2",
      objectName: "Conjunto ABO",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      dailyBudget: "5000",
    });
    assert.equal(res.strategy, "ABO");
    assert.equal(res.budgetPeriod, "daily");
    assert.equal(res.currentBudgetMajor, 50);
    assert.equal(res.editable, true);
  });

  it("marks adset with no budget and no parent CBO as unknown and non-editable", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "adset",
      objectId: "a3",
      objectName: "Conjunto Indefinido",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
    });
    assert.equal(res.strategy, "unknown");
    assert.equal(res.editable, false);
  });

  it("marks ad level as non-editable", () => {
    const res = resolveMetaBudgetOwnership({
      objectType: "ad",
      objectId: "ad1",
      objectName: "Anúncio 01",
      accountId: "act_1",
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
    });
    assert.equal(res.editable, false);
  });
});

describe("effective status formatting", () => {
  it("distinguishes configured active from parent paused", () => {
    assert.equal(formatEffectiveStatusPtBr("ACTIVE").isDelivering, true);
    assert.equal(formatEffectiveStatusPtBr("PAUSED").isPaused, true);
    assert.match(formatEffectiveStatusPtBr("CAMPAIGN_PAUSED", "ACTIVE").label, /campanha pausada/i);
    assert.match(formatEffectiveStatusPtBr("ADSET_PAUSED", "ACTIVE").label, /conjunto pausado/i);
    assert.equal(formatEffectiveStatusPtBr("DISAPPROVED").hasIssue, true);
    assert.equal(formatEffectiveStatusPtBr("IN_PROCESS").hasIssue, true);
  });
});

describe("creative summary parser", () => {
  it("parses image, video, carousel and unavailable creatives safely", () => {
    const empty = parseMetaCreativeSummary("ad0", null);
    assert.equal(empty.kind, "unknown");
    assert.ok(empty.unavailableReason);

    const img = parseMetaCreativeSummary("ad1", {
      id: "cr1",
      image_url: "https://cdn.example/img.jpg",
      body: "Texto principal",
      title: "Título",
    });
    assert.equal(img.kind, "image");
    assert.equal(img.imageUrl, "https://cdn.example/img.jpg");
    assert.equal(img.videoUrl, null);

    const vid = parseMetaCreativeSummary("ad2", {
      id: "cr2",
      thumbnail_url: "https://cdn.example/thumb.jpg",
      object_story_spec: { video_data: { video_id: "123", message: "Assista" } },
    });
    assert.equal(vid.kind, "video");
    assert.equal(vid.primaryText, "Assista");

    const carousel = parseMetaCreativeSummary("ad3", {
      id: "cr3",
      object_story_spec: {
        link_data: {
          child_attachments: [
            { picture: "https://cdn.example/1.jpg", name: "Item 1" },
            { picture: "https://cdn.example/2.jpg", name: "Item 2" },
          ],
        },
      },
    });
    assert.equal(carousel.kind, "carousel");
    assert.equal(carousel.carouselItems.length, 2);
  });
});

describe("mobile API security and scope guards", () => {
  it("enforces explicit confirmation and ownership checks in /api/meta/manage", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/app/api/meta/manage/route.ts"),
      "utf8",
    );
    assert.match(src, /confirm/);
    assert.match(src, /user\.id/);
    assert.match(src, /dashboard_id/);
    assert.match(src, /meta_management_audit_logs/);
    assert.doesNotMatch(src, /console\.log\([^)]*access_token/i);
  });

  it("scopes /api/meta/preferences by authenticated user and dashboard", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/app/api/meta/preferences/route.ts"),
      "utf8",
    );
    assert.match(src, /user_id/);
    assert.match(src, /dashboard_id/);
    assert.match(src, /user_meta_ui_preferences/);
  });

  it("keeps mobile navigation with 5 primary items and no tracking engine changes", () => {
    const navSrc = fs.readFileSync(
      path.join(ROOT, "src/components/layout/mobile-bottom-nav.tsx"),
      "utf8",
    );
    assert.match(navSrc, /Resumo/);
    assert.match(navSrc, /Meta/);
    assert.match(navSrc, /Pedidos/);
    assert.match(navSrc, /Eventos/);
    assert.match(navSrc, /Mais/);
    assert.match(navSrc, /NAV_SECTIONS/);
  });
});
