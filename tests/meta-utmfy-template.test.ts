import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  isRestrictedOperationalStatus,
  mapMetaAccountStatusLabel,
  resolveEffectiveMetaAdStatus,
} from "@/lib/meta/ad-status";
import {
  DEFAULT_ACCOUNT_COLUMNS,
  DEFAULT_CAMPAIGN_COLUMNS,
  META_COLUMNS,
  parseStoredMetaAdvanced,
  parseStoredMetaColumns,
} from "@/components/meta/meta-columns-config";
import {
  buildMetaPortfolioOptions,
  filterRowsForDashboard,
  PERSONAL_BM_ID,
  resolveScopedMetaAccounts,
  type MetaAccountOption,
} from "@/lib/meta/portfolio-helpers";

test("01. mapMetaAccountStatusLabel e isRestrictedOperationalStatus classificam status da Meta corretamente", () => {
  assert.deepEqual(mapMetaAccountStatusLabel(1), {
    label: "Ativa",
    isRestricted: false,
    isActive: true,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(2), {
    label: "Desativada",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(3), {
    label: "Pendente",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(7), {
    label: "Em análise",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(8), {
    label: "Aguardando pagamento",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(9), {
    label: "Em carência",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(100), {
    label: "Encerrada",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(101), {
    label: "Encerrada",
    isRestricted: true,
    isActive: false,
  });
  assert.deepEqual(mapMetaAccountStatusLabel(0), {
    label: "Pausada",
    isRestricted: false,
    isActive: false,
  });

  assert.equal(isRestrictedOperationalStatus("DISAPPROVED"), true);
  assert.equal(isRestrictedOperationalStatus("WITH_ISSUES"), true);
  assert.equal(isRestrictedOperationalStatus("PENDING_BILLING_INFO"), true);
  assert.equal(isRestrictedOperationalStatus("UNSETTLED"), true);
  assert.equal(isRestrictedOperationalStatus("ACTIVE"), false);
  assert.equal(isRestrictedOperationalStatus("PAUSED"), false);

  assert.equal(
    resolveEffectiveMetaAdStatus({
      adEffectiveStatus: "ACTIVE",
      adStatus: "ACTIVE",
      adsetEffectiveStatus: "ACTIVE",
      campaignEffectiveStatus: "ACTIVE",
    }),
    "ACTIVE",
  );
  assert.equal(
    resolveEffectiveMetaAdStatus({
      adEffectiveStatus: "ACTIVE",
      adsetEffectiveStatus: "PAUSED",
    }),
    "ADSET_PAUSED",
  );
  assert.equal(
    resolveEffectiveMetaAdStatus({
      adEffectiveStatus: "ACTIVE",
      campaignEffectiveStatus: "PAUSED",
    }),
    "CAMPAIGN_PAUSED",
  );
  assert.equal(
    resolveEffectiveMetaAdStatus({
      adEffectiveStatus: "ACTIVE",
      campaignEffectiveStatus: "ARCHIVED",
    }),
    "ARCHIVED",
  );
});

test("02. Colunas padrão e customizáveis seguem exatamente os Anexos 4–7 da UTMfy", () => {
  assert.deepEqual(DEFAULT_CAMPAIGN_COLUMNS, [
    "budget",
    "lastUpdatedAt",
    "sales",
    "cpa",
    "spend",
    "revenue",
    "profit",
    "roas",
    "margin",
    "roi",
    "ic",
    "cpi",
    "cpc",
    "ctr",
    "cpm",
    "impressions",
    "linkClicks",
    "bidCap",
    "minSpend",
    "maxSpend",
  ]);
  assert.equal(DEFAULT_CAMPAIGN_COLUMNS.length, 20);
  assert.deepEqual(DEFAULT_ACCOUNT_COLUMNS.slice(0, 4), [
    "cardCycle",
    "creditCard",
    "accountStatus",
    "accountTotalSpent",
  ]);

  const allIds = new Set(META_COLUMNS.map((c) => c.id));
  assert.equal(allIds.size, 32);
  for (const extra of [
    "cardCycle",
    "creditCard",
    "accountStatus",
    "accountTotalSpent",
    "productCosts",
    "conversations",
    "costPerConversation",
    "individualSales",
    "pageViews",
    "costPerPageView",
    "reach",
    "frequency",
  ]) {
    assert.equal(allIds.has(extra as never), true, `Missing column ${extra}`);
  }

  assert.deepEqual(parseStoredMetaColumns(null, "campaigns"), DEFAULT_CAMPAIGN_COLUMNS);
  assert.deepEqual(
    parseStoredMetaColumns('["sales","invalid","roas"]', "campaigns"),
    ["sales", "roas"],
  );
  assert.deepEqual(
    parseStoredMetaColumns("not-json", "accounts"),
    DEFAULT_ACCOUNT_COLUMNS,
  );
  assert.deepEqual(parseStoredMetaAdvanced('{"ignoreUnselected":true,"defaultStatus":"active"}'), {
    ignoreUnselected: true,
    defaultStatus: "active",
  });
  assert.deepEqual(parseStoredMetaAdvanced('{"defaultStatus":"bogus"}'), {
    ignoreUnselected: false,
    defaultStatus: "all",
  });
});

test("03. Todas as rotas e helpers Meta (incluindo refresh-accounts) permanecem estritamente read-only", () => {
  const root = process.cwd();
  const scanDirs = ["src/lib/meta", "src/app/api/meta"];
  const violations: string[] = [];

  const ALLOWED_EXPLICIT_WRITE_MODULES = new Set([
    "src/lib/meta/manage-service.ts",
  ]);

  function walk(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const relPath = path.relative(root, fullPath).replace(/\\/g, "/");
        const content = fs.readFileSync(fullPath, "utf8");
        if (
          /graph\.facebook\.com[\s\S]{0,240}method:\s*["'](POST|PUT|PATCH|DELETE)["']/i.test(
            content,
          )
        ) {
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
  }

  for (const rel of scanDirs) walk(path.join(root, rel));
  assert.deepEqual(violations, []);

  for (const required of [
    "src/lib/meta/portfolio-helpers.ts",
    "src/lib/meta/accounts-hierarchy.ts",
    "src/app/api/meta/refresh-accounts/route.ts",
    "src/app/api/meta/portfolios/route.ts",
    "src/app/api/meta/select-account/route.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(root, required)), true, `Missing ${required}`);
  }
});

test("04. buildMetaPortfolioOptions agrupa múltiplas BMs + conta pessoal por último e resolveScopedMetaAccounts filtra corretamente", () => {
  const sample: MetaAccountOption[] = [
    {
      id: "uuid-iab2",
      accountId: "2221194491842853",
      name: "IAB2",
      platform: "meta",
      status: "active",
      selected: false,
      businessId: "bm-iab",
      businessName: "iab.fapegma",
      lastSyncAt: null,
      profileName: "Roberto R Barros",
    },
    {
      id: "uuid-iab",
      accountId: "2249948599167428",
      name: "IAB",
      platform: "meta",
      status: "active",
      selected: true,
      businessId: "bm-iab",
      businessName: "iab.fapegma",
      lastSyncAt: null,
      profileName: "Roberto R Barros",
    },
    {
      id: "uuid-pepita",
      accountId: "9999999999",
      name: "Pepita 01",
      platform: "meta",
      status: "active",
      selected: false,
      businessId: "bm-pepita",
      businessName: "Pepita Car",
      lastSyncAt: null,
      profileName: "Roberto R Barros",
    },
    {
      id: "uuid-personal",
      accountId: "1111111111",
      name: "Conta Pessoal",
      platform: "meta",
      status: "active",
      selected: false,
      businessId: PERSONAL_BM_ID,
      businessName: "Roberto R Barros (Sua conta)",
      lastSyncAt: null,
      profileName: "Roberto R Barros",
    },
  ];

  const grouped = buildMetaPortfolioOptions(sample, [
    { id: "bm-empty", name: "BM INFOR BK2", isPersonal: false },
  ]);

  assert.deepEqual(
    grouped.businesses.map((b) => [b.name, b.accountCount, b.isPersonal]),
    [
      ["BM INFOR BK2", 0, false],
      ["iab.fapegma", 2, false],
      ["Pepita Car", 1, false],
      ["Roberto R Barros (Sua conta)", 1, true],
    ],
  );
  assert.deepEqual(
    grouped.accounts.map((a) => a.name),
    ["Conta Pessoal", "IAB", "IAB2", "Pepita 01"],
  );

  // Default (bm=all, conta=all) returns only selected account
  assert.deepEqual(
    resolveScopedMetaAccounts(grouped.accounts, "all", "all").map((a) => a.id),
    ["uuid-iab"],
  );
  // BM filter returns all accounts in that BM
  assert.deepEqual(
    resolveScopedMetaAccounts(grouped.accounts, "bm-iab", "all").map((a) => a.name),
    ["IAB", "IAB2"],
  );
  // Explicit account filter overrides BM and selected flag
  assert.deepEqual(
    resolveScopedMetaAccounts(grouped.accounts, "bm-iab", "uuid-iab2").map((a) => a.name),
    ["IAB2"],
  );
  // Fallback when none selected returns first account
  const noneSelected = grouped.accounts.map((a) => ({ ...a, selected: false }));
  assert.deepEqual(
    resolveScopedMetaAccounts(noneSelected, "all", "all").map((a) => a.name),
    ["Conta Pessoal"],
  );
});

test("05. filterRowsForDashboard isola estritamente dashboards recém-criados (sem herdar contas de outros dashboards ou nulas)", () => {
  const rows = [
    { id: "acc-principal", dashboard_id: "dash-principal" },
    { id: "acc-cavando", dashboard_id: "dash-cavando" },
    { id: "acc-legacy-null", dashboard_id: null },
  ];

  // Newly created dashboard ("TESTE", non-default) MUST start 100% empty
  assert.deepEqual(
    filterRowsForDashboard(rows, "dash-teste", false).map((r) => r.id),
    [],
  );

  // Non-default dashboard with its own rows sees ONLY its own rows
  assert.deepEqual(
    filterRowsForDashboard(rows, "dash-cavando", false).map((r) => r.id),
    ["acc-cavando"],
  );

  // Default dashboard sees its own rows plus unassigned legacy null rows, never other dashboards
  assert.deepEqual(
    filterRowsForDashboard(rows, "dash-principal", true).map((r) => r.id),
    ["acc-principal", "acc-legacy-null"],
  );
});
