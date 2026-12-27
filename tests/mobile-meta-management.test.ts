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
import {
  handleMetaManageGet,
  handleMetaManagePost,
  type AuditLogInput,
  type ManageServiceDeps,
} from "@/lib/meta/manage-service";

const ROOT = process.cwd();

const DASH_ID = "11111111-1111-4111-8111-111111111111";
const ACC_RECORD_ID = "22222222-2222-4222-8222-222222222222";
const ACC_EXT_ID = "98765432101234";
const CAMP_ID = "12000000000001";
const ADSET_ID = "12000000000002";
const AD_ID = "12000000000003";

function jsonResp(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeDeps(
  fetchImpl: typeof fetch,
  overrides?: Partial<ManageServiceDeps>,
): { deps: ManageServiceDeps; audits: AuditLogInput[] } {
  const audits: AuditLogInput[] = [];
  const deps: ManageServiceDeps = {
    userId: "user-abc",
    async resolveDashboard(requested) {
      return requested === DASH_ID ? DASH_ID : null;
    },
    async resolveScopedAccount({ dashboardId, accountRecordId, externalAccountId }) {
      if (dashboardId !== DASH_ID) return null;
      if (accountRecordId && accountRecordId !== ACC_RECORD_ID) return null;
      if (externalAccountId && externalAccountId !== ACC_EXT_ID) return null;
      return {
        recordId: ACC_RECORD_ID,
        externalAccountId: ACC_EXT_ID,
        accountName: "Conta Teste",
        accessToken: "fake-token-never-logged",
      };
    },
    async writeAuditLog(entry) {
      audits.push(entry);
      return { ok: true };
    },
    fetchImpl,
    ...overrides,
  };
  return { deps, audits };
}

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
  it("detects CBO daily and lifetime campaign budgets", () => {
    const daily = resolveMetaBudgetOwnership({
      objectType: "campaign",
      objectId: CAMP_ID,
      objectName: "Campanha CBO",
      accountId: ACC_EXT_ID,
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      dailyBudget: "10000",
    });
    assert.equal(daily.strategy, "CBO");
    assert.equal(daily.budgetPeriod, "daily");
    assert.equal(daily.currentBudgetMajor, 100);
    assert.equal(daily.editable, true);

    const lifetime = resolveMetaBudgetOwnership({
      objectType: "campaign",
      objectId: CAMP_ID,
      objectName: "Campanha Lifetime",
      accountId: ACC_EXT_ID,
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      lifetimeBudget: "50000",
    });
    assert.equal(lifetime.strategy, "CBO");
    assert.equal(lifetime.budgetPeriod, "lifetime");
    assert.equal(lifetime.editable, true);
  });

  it("handles ABO campaign, CBO adset, ABO adset, unknown adset, and ad level", () => {
    assert.equal(
      resolveMetaBudgetOwnership({
        objectType: "campaign",
        objectId: CAMP_ID,
        objectName: "ABO",
        accountId: ACC_EXT_ID,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
      }).editable,
      false,
    );

    const cboAdset = resolveMetaBudgetOwnership({
      objectType: "adset",
      objectId: ADSET_ID,
      objectName: "Conjunto CBO",
      accountId: ACC_EXT_ID,
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      parentCampaign: { id: CAMP_ID, name: "CBO", dailyBudget: "10000" },
    });
    assert.equal(cboAdset.strategy, "CBO");
    assert.equal(cboAdset.editable, false);

    const aboAdset = resolveMetaBudgetOwnership({
      objectType: "adset",
      objectId: ADSET_ID,
      objectName: "Conjunto ABO",
      accountId: ACC_EXT_ID,
      currency: "BRL",
      configuredStatus: "ACTIVE",
      effectiveStatus: "ACTIVE",
      dailyBudget: "5000",
    });
    assert.equal(aboAdset.strategy, "ABO");
    assert.equal(aboAdset.editable, true);

    assert.equal(
      resolveMetaBudgetOwnership({
        objectType: "adset",
        objectId: ADSET_ID,
        objectName: "Indefinido",
        accountId: ACC_EXT_ID,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
      }).editable,
      false,
    );

    assert.equal(
      resolveMetaBudgetOwnership({
        objectType: "ad",
        objectId: AD_ID,
        objectName: "Ad",
        accountId: ACC_EXT_ID,
        currency: "BRL",
        configuredStatus: "ACTIVE",
        effectiveStatus: "ACTIVE",
      }).editable,
      false,
    );
  });
});

describe("effective status and creative parser", () => {
  it("distinguishes configured active from parent paused", () => {
    assert.equal(formatEffectiveStatusPtBr("ACTIVE").isDelivering, true);
    assert.equal(formatEffectiveStatusPtBr("PAUSED").isPaused, true);
    assert.match(formatEffectiveStatusPtBr("CAMPAIGN_PAUSED", "ACTIVE").label, /campanha pausada/i);
    assert.match(formatEffectiveStatusPtBr("ADSET_PAUSED", "ACTIVE").label, /conjunto pausado/i);
  });

  it("parses image, video, carousel and unavailable creatives safely", () => {
    assert.equal(parseMetaCreativeSummary("ad0", null).kind, "unknown");
    assert.equal(
      parseMetaCreativeSummary("ad1", {
        id: "cr1",
        image_url: "https://cdn.example/img.jpg",
      }).kind,
      "image",
    );
    assert.equal(
      parseMetaCreativeSummary("ad2", {
        id: "cr2",
        thumbnail_url: "https://cdn.example/t.jpg",
        object_story_spec: { video_data: { video_id: "123" } },
      }).kind,
      "video",
    );
    assert.equal(
      parseMetaCreativeSummary("ad3", {
        id: "cr3",
        object_story_spec: {
          link_data: {
            child_attachments: [
              { picture: "https://cdn.example/1.jpg" },
              { picture: "https://cdn.example/2.jpg" },
            ],
          },
        },
      }).kind,
      "carousel",
    );
  });
});

describe("behavioral tests for Meta manage-service", () => {
  it("pauses and reactivates campaign, adset, and ad using canonical status field", async () => {
    for (const [objectType, objectId] of [
      ["campaign", CAMP_ID],
      ["adset", ADSET_ID],
      ["ad", AD_ID],
    ] as const) {
      let step = 0;
      const { deps, audits } = makeDeps(async (url, init) => {
        assert.match(String(url), new RegExp(objectId));
        if (init?.method === "POST") {
          assert.match(String(init.body), /status=PAUSED/);
          return jsonResp({ success: true });
        }
        step += 1;
        return jsonResp({
          id: objectId,
          name: `Obj ${objectType}`,
          account_id: ACC_EXT_ID,
          status: step === 1 ? "ACTIVE" : "PAUSED",
          effective_status: step === 1 ? "ACTIVE" : "PAUSED",
        });
      });

      const res = await handleMetaManagePost(
        {
          action: "update_status",
          confirm: true,
          dashboardId: DASH_ID,
          objectType,
          objectId,
          accountRecordId: ACC_RECORD_ID,
          accountId: ACC_EXT_ID,
          status: "PAUSED",
        },
        deps,
      );

      assert.equal(res.status, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.confirmedFromMeta, true);
      assert.equal(res.body.previousStatus, "ACTIVE");
      assert.equal(res.body.configuredStatus, "PAUSED");
      assert.equal(audits.length, 1);
      assert.equal(audits[0].result_status, "success");
      assert.equal(audits[0].ad_account_record_id, ACC_RECORD_ID);
      assert.equal(audits[0].ad_account_id, ACC_EXT_ID);
    }
  });

  it("rejects missing status (e.g. legacy nextStatus) and missing confirmation", async () => {
    const { deps } = makeDeps(async () => jsonResp({}));
    const noConfirm = await handleMetaManagePost(
      {
        action: "update_status",
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        status: "PAUSED",
      },
      deps,
    );
    assert.equal(noConfirm.status, 400);

    const wrongField = await handleMetaManagePost(
      {
        action: "update_status",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        nextStatus: "PAUSED",
      },
      deps,
    );
    assert.equal(wrongField.status, 400);
  });

  it("fails closed when Meta object account_id is missing or belongs to another account", async () => {
    const { deps } = makeDeps(async () =>
      jsonResp({
        id: CAMP_ID,
        name: "Foreign",
        account_id: "99999999999999",
        status: "ACTIVE",
        effective_status: "ACTIVE",
      }),
    );
    const res = await handleMetaManagePost(
      {
        action: "update_status",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        accountId: ACC_EXT_ID,
        status: "PAUSED",
      },
      deps,
    );
    assert.equal(res.status, 403);
  });

  it("returns indeterminate (202) and never fakes success when Meta re-read fails", async () => {
    let getCount = 0;
    const { deps, audits } = makeDeps(async (_url, init) => {
      if (init?.method === "POST") return jsonResp({ success: true });
      getCount += 1;
      if (getCount === 1) {
        return jsonResp({
          id: CAMP_ID,
          name: "Camp",
          account_id: ACC_EXT_ID,
          status: "ACTIVE",
          effective_status: "ACTIVE",
        });
      }
      return jsonResp({ error: { message: "temp error" } }, 500);
    });

    const res = await handleMetaManagePost(
      {
        action: "update_status",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        status: "PAUSED",
      },
      deps,
    );
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.outcome, "indeterminate");
    assert.equal(res.body.confirmedFromMeta, false);
    assert.equal(audits[0].result_status, "indeterminate");
  });

  it("refuses budget operations when official currency cannot be verified", async () => {
    const { deps } = makeDeps(async () => jsonResp({ error: { code: 190 } }, 401));
    const url = new URL(
      `https://rrbfy.local/api/meta/manage?action=inspect&dashboardId=${DASH_ID}&objectType=campaign&objectId=${CAMP_ID}&accountRecordId=${ACC_RECORD_ID}`,
    );
    const res = await handleMetaManageGet(url, deps);
    assert.equal(res.status, 502);
    assert.equal(res.body.code, "currency_unavailable");
  });

  it("blocks adset budget edits when parent campaign lookup fails", async () => {
    const { deps } = makeDeps(async (url) => {
      const s = String(url);
      if (s.includes(`act_${ACC_EXT_ID}`)) return jsonResp({ currency: "BRL" });
      if (s.includes(ADSET_ID)) {
        return jsonResp({
          id: ADSET_ID,
          name: "Conjunto",
          account_id: ACC_EXT_ID,
          status: "ACTIVE",
          effective_status: "ACTIVE",
          daily_budget: "5000",
          campaign_id: CAMP_ID,
        });
      }
      return jsonResp({ error: { message: "down" } }, 500);
    });

    const url = new URL(
      `https://rrbfy.local/api/meta/manage?action=inspect&dashboardId=${DASH_ID}&objectType=adset&objectId=${ADSET_ID}&accountRecordId=${ACC_RECORD_ID}`,
    );
    const res = await handleMetaManageGet(url, deps);
    assert.equal(res.status, 200);
    const insp = res.body.inspection as { editable: boolean; strategy: string };
    assert.equal(insp.editable, false);
    assert.equal(insp.strategy, "unknown");
  });

  it("rejects budget update with 409 state_changed on strategy/currency/previous value drift", async () => {
    const { deps } = makeDeps(async (url) => {
      const s = String(url);
      if (s.includes(`act_${ACC_EXT_ID}`)) return jsonResp({ currency: "USD" });
      return jsonResp({
        id: CAMP_ID,
        name: "Camp CBO",
        account_id: ACC_EXT_ID,
        status: "ACTIVE",
        effective_status: "ACTIVE",
        daily_budget: "15000",
      });
    });

    const res = await handleMetaManagePost(
      {
        action: "update_budget",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        expectedStrategy: "CBO",
        expectedPeriod: "daily",
        expectedCurrency: "BRL",
        expectedPreviousBudgetMajor: 100,
        newBudgetMajor: 200,
      },
      deps,
    );
    assert.equal(res.status, 409);
    assert.equal(res.body.code, "state_changed");
  });

  it("surfaces auditWarning explicitly when audit logging fails", async () => {
    let getCount = 0;
    const { deps } = makeDeps(
      async (_url, init) => {
        if (init?.method === "POST") return jsonResp({ success: true });
        getCount += 1;
        return jsonResp({
          id: CAMP_ID,
          name: "Camp",
          account_id: ACC_EXT_ID,
          status: getCount === 1 ? "ACTIVE" : "PAUSED",
          effective_status: getCount === 1 ? "ACTIVE" : "PAUSED",
        });
      },
      {
        async writeAuditLog() {
          return { ok: false, error: "Auditoria indisponível." };
        },
      },
    );

    const res = await handleMetaManagePost(
      {
        action: "update_status",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        status: "PAUSED",
      },
      deps,
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.auditLogged, false);
    assert.equal(res.body.auditWarning, "Auditoria indisponível.");
  });
});

describe("migration numbering and audit log security", () => {
  it("uses migration 017 without conflicting with 013..016 and locks audit inserts to service_role", () => {
    assert.equal(
      fs.existsSync(path.join(ROOT, "supabase/migrations/013_mobile_meta_preferences.sql")),
      false,
    );
    const mig = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/017_mobile_meta_preferences.sql"),
      "utf8",
    );
    assert.match(mig, /revoke all on public\.meta_management_audit_logs from anon, authenticated/i);
    assert.match(mig, /grant select on public\.meta_management_audit_logs to authenticated/i);
    assert.doesNotMatch(mig, /create policy meta_management_audit_logs_insert_own/i);
  });

  it("does not silently truncate selected mobile metrics with slice(0, 9)", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/components/meta/mobile/meta-mobile-view.tsx"),
      "utf8",
    );
    assert.doesNotMatch(src, /\.slice\(0,\s*9\)/);
    assert.match(src, /Ver todas as métricas/);
  });

  it("rejects update_budget with 400 when confirmation context fields are missing before calling Meta", async () => {
    let fetchCalls = 0;
    const { deps } = makeDeps(async () => {
      fetchCalls += 1;
      return jsonResp({});
    });
    const res = await handleMetaManagePost(
      {
        action: "update_budget",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        newBudgetMajor: 200,
      },
      deps,
    );
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "missing_confirmation_context");
    assert.equal(fetchCalls, 0);
  });

  it("treats update_budget POST timeout/network failure as indeterminate with audit log and requireRefresh", async () => {
    const { deps, audits } = makeDeps(async (url, init) => {
      const s = String(url);
      if (init?.method === "POST") {
        throw new Error("AbortError: timeout");
      }
      if (s.includes(`act_${ACC_EXT_ID}`)) return jsonResp({ currency: "BRL" });
      return jsonResp({
        id: CAMP_ID,
        name: "Camp CBO",
        account_id: ACC_EXT_ID,
        status: "ACTIVE",
        effective_status: "ACTIVE",
        daily_budget: "10000",
      });
    });

    const res = await handleMetaManagePost(
      {
        action: "update_budget",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        expectedStrategy: "CBO",
        expectedPeriod: "daily",
        expectedCurrency: "BRL",
        expectedPreviousBudgetMajor: 100,
        newBudgetMajor: 150,
      },
      deps,
    );
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.outcome, "indeterminate");
    assert.equal(res.body.requireRefresh, true);
    assert.equal(res.body.code, "network_or_timeout");
    assert.equal(audits[0].result_status, "indeterminate");
    assert.equal(audits[0].error_code, "network_or_timeout");
  });

  it("treats update_status POST timeout/network failure as indeterminate with audit log and requireRefresh", async () => {
    const { deps, audits } = makeDeps(async (_url, init) => {
      if (init?.method === "POST") {
        throw new Error("TypeError: fetch failed");
      }
      return jsonResp({
        id: CAMP_ID,
        name: "Camp",
        account_id: ACC_EXT_ID,
        status: "ACTIVE",
        effective_status: "ACTIVE",
      });
    });

    const res = await handleMetaManagePost(
      {
        action: "update_status",
        confirm: true,
        dashboardId: DASH_ID,
        objectType: "campaign",
        objectId: CAMP_ID,
        accountRecordId: ACC_RECORD_ID,
        status: "PAUSED",
      },
      deps,
    );
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.outcome, "indeterminate");
    assert.equal(res.body.requireRefresh, true);
    assert.equal(res.body.code, "network_or_timeout");
    assert.equal(audits[0].result_status, "indeterminate");
  });

  it("surfaces auditWarning and locks retry in MetaStatusSheet", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/components/meta/mobile/meta-status-sheet.tsx"),
      "utf8",
    );
    assert.match(src, /auditWarning/);
    assert.match(src, /mustRefresh/);
    assert.match(src, /Aviso de auditoria/);
  });
});
