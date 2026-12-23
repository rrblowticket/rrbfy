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

  function walk(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const content = fs.readFileSync(fullPath, "utf8");
        if (
          /graph\.facebook\.com[\s\S]{0,240}method:\s*["'](POST|PUT|PATCH|DELETE)["']/i.test(
            content,
          )
        ) {
          violations.push(path.relative(root, fullPath));
        }
      }
    }
  }

  for (const rel of scanDirs) walk(path.join(root, rel));
  assert.deepEqual(violations, []);

  const refreshRoute = path.join(
    root,
    "src/app/api/meta/refresh-accounts/route.ts",
  );
  assert.equal(fs.existsSync(refreshRoute), true);
});
