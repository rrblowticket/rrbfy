import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import {
  isPlatformWebhookSmokeTestPayload,
  isSyntheticWebhookSmokeTestOrder,
  normalizePayload,
  rootCheckoutKey,
} from "@/lib/webhooks/normalize";
import {
  orderBelongsToDashboard,
  resolveOrderDashboardId,
  type OrderRoutingContext,
} from "@/lib/data/order-routing";
import { auditMetaAdNode } from "@/lib/tracking/meta-ad-utm-audit";

test("1. Hotmart synthetic webhook smoke test (R$ 1.500,00 / R$ 1.350,50) is filtered while real PIX test sales total R$ 63,70 bruto / R$ 51,62 líquido", () => {
  const hotmartPingPayload = {
    id: "evt-smoke-1",
    event: "PURCHASE_APPROVED",
    hottok: "real-hottok-123",
    data: {
      product: { id: 0, name: "Produto test postback2" },
      buyer: { email: "testeComprador271101postman15@example.com" },
      commissions: [
        { source: "MARKETPLACE", value: 149.5 },
        { source: "PRODUCER", value: 1350.5 },
      ],
      purchase: {
        transaction: "HP16015479281022",
        status: "WAITING_PAYMENT",
        order_date: 1511783344000,
        price: { value: 1500.0 },
        payment: { type: "PIX" },
      },
    },
  };

  assert.equal(isPlatformWebhookSmokeTestPayload("hotmart", hotmartPingPayload), true);
  assert.equal(normalizePayload("hotmart", hotmartPingPayload), null);
  assert.equal(
    isSyntheticWebhookSmokeTestOrder({
      platform: "hotmart",
      external_order_id: "HP16015479281022",
      product_name: "Produto test postback2",
    }),
    true,
  );

  const realPayloads = [
    {
      event: "PURCHASE_BILLET_PRINTED",
      data: {
        product: { id: 7771, name: "Cavando o Poço em Tempo de Crise" },
        buyer: { email: "roberto@real.com" },
        commissions: [
          { source: "MARKETPLACE", value: 5.25 },
          { source: "PRODUCER", value: 22.65 },
        ],
        purchase: {
          transaction: "HP0384098552C1",
          status: "WAITING_PAYMENT",
          order_date: Date.parse("2026-12-23T02:01:03Z"),
          price: { value: 27.9 },
          payment: { type: "PIX" },
        },
      },
    },
    {
      event: "PURCHASE_BILLET_PRINTED",
      data: {
        product: { id: 7772, name: "Diário de Fé e Recomeço" },
        buyer: { email: "roberto@real.com" },
        commissions: [
          { source: "MARKETPLACE", value: 1.58 },
          { source: "PRODUCER", value: 6.32 },
        ],
        purchase: {
          transaction: "HP0384098552C2",
          status: "WAITING_PAYMENT",
          order_date: Date.parse("2026-12-23T02:01:03Z"),
          price: { value: 7.9 },
          payment: { type: "PIX" },
        },
      },
    },
    {
      event: "PURCHASE_BILLET_PRINTED",
      data: {
        product: { id: 7771, name: "Cavando o Poço em Tempo de Crise" },
        buyer: { email: "roberto@real.com" },
        commissions: [
          { source: "MARKETPLACE", value: 5.25 },
          { source: "PRODUCER", value: 22.65 },
        ],
        purchase: {
          transaction: "HP3618343779",
          status: "WAITING_PAYMENT",
          order_date: Date.parse("2026-12-23T01:30:00Z"),
          price: { value: 27.9 },
          payment: { type: "PIX" },
        },
      },
    },
  ];

  const normalized = realPayloads
    .map((p) => normalizePayload("hotmart", p))
    .filter((o): o is NonNullable<typeof o> => Boolean(o));

  assert.equal(normalized.length, 3);
  const checkouts = new Set(
    normalized.map((o) => rootCheckoutKey("hotmart", o.externalOrderId)),
  );
  assert.equal(checkouts.size, 2);

  const gross = Number(
    normalized.reduce((acc, o) => acc + o.grossAmount, 0).toFixed(2),
  );
  const net = Number(
    normalized.reduce((acc, o) => acc + o.netAmount, 0).toFixed(2),
  );
  assert.equal(gross, 63.7);
  assert.equal(net, 51.62);
});

test("2. Multi-dashboard product stem matching and Order Bump sibling inheritance isolate dashboards", () => {
  const ctx: OrderRoutingContext = {
    testDashboardByShortId: new Map(),
    campaignIdToDashboard: new Map(),
    campaignNameToDashboard: new Map(),
    pixelProductToDashboard: new Map(),
    learnedProductToDashboard: new Map(),
    checkoutRootToDashboard: new Map([
      ["hotmart:HP0384098552", "dash-cavando"],
    ]),
    dashboardStems: [
      { dashId: "dash-vistoria", stem: "vistoria de bolso" },
      { dashId: "dash-renave", stem: "renave" },
      { dashId: "dash-cavando", stem: "cavando o poco" },
    ],
    platformWebhooksByDashboard: new Map([
      ["hotmart", new Set(["dash-vistoria", "dash-renave", "dash-cavando"])],
    ]),
    defaultDashboardId: "dash-vistoria",
  };

  // Main product matches "Dashboard Cavando o Poço" even if stale DB dashboard_id pointed elsewhere
  const cavandoMain = {
    external_order_id: "HP0384098552C1",
    platform: "hotmart",
    product_name: "Cavando o Poço em Tempo de Crise",
    dashboard_id: "dash-vistoria",
  };
  assert.equal(resolveOrderDashboardId(cavandoMain, ctx), "dash-cavando");
  assert.equal(orderBelongsToDashboard(cavandoMain, "dash-cavando", false, ctx), true);
  assert.equal(orderBelongsToDashboard(cavandoMain, "dash-vistoria", true, ctx), false);

  // Order Bump inherits "dash-cavando" from sibling root checkout key HP0384098552
  const cavandoBump = {
    external_order_id: "HP0384098552C2",
    platform: "hotmart",
    product_name: "Diário de Fé e Recomeço",
    dashboard_id: "dash-vistoria",
  };
  assert.equal(resolveOrderDashboardId(cavandoBump, ctx), "dash-cavando");
  assert.equal(orderBelongsToDashboard(cavandoBump, "dash-cavando", false, ctx), true);
  assert.equal(orderBelongsToDashboard(cavandoBump, "dash-renave", false, ctx), false);

  // RENAVE order never leaks into "Dashboard Cavando o Poço"
  const renaveOrder = {
    external_order_id: "HP1834356719",
    platform: "hotmart",
    product_name: "RENAVE na Prática",
    dashboard_id: null,
  };
  assert.equal(resolveOrderDashboardId(renaveOrder, ctx), "dash-renave");
  assert.equal(orderBelongsToDashboard(renaveOrder, "dash-cavando", false, ctx), false);
});

test("3. utm-script.js replaces static placeholder sck=lp_claudio2_hero while preserving it in src", () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/utm-script.js/route.ts"),
    "utf8",
  );
  const match = /const SCRIPT = `([\s\S]*?)`;/.exec(routeSrc);
  assert.ok(match, "SCRIPT template literal must exist in utm-script.js route");
  const scriptCode = match[1].replace(/\\\\/g, "\\");

  const anchor = {
    attrs: {
      href: "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10&sck=lp_claudio2_hero",
    } as Record<string, string>,
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
    setAttribute(name: string, val: string) {
      this.attrs[name] = val;
    },
  };

  const storage = new Map<string, string>();
  const context = {
    URL,
    URLSearchParams,
    window: {
      location: {
        origin: "https://livro.iabfapegma.com.br",
        pathname: "/",
        search:
          "?utm_source=FB&utm_campaign=CampanhaTesteUtms|0000000000000001&utm_medium=adsetTesteUtms|0000000000000002&utm_content=ContentTesteUtms|0000000000000003&utm_term=rrbfy_test_a1b2c3d4",
      },
    },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
    document: {
      readyState: "complete",
      documentElement: {},
      querySelectorAll: (sel: string) => (sel === "a[href]" ? [anchor] : []),
      addEventListener: () => {},
    },
  };

  vm.runInNewContext(scriptCode, context);

  const decorated = new URL(anchor.attrs.href);
  const expected =
    "FB|CampanhaTesteUtms|0000000000000001|adsetTesteUtms|0000000000000002|ContentTesteUtms|0000000000000003|rrbfy_test_a1b2c3d4";
  assert.equal(decorated.searchParams.get("sck"), expected);
  assert.equal(decorated.searchParams.get("xcod"), expected);
  assert.equal(decorated.searchParams.get("src"), "lp_claudio2_hero");
});

test("4. auditMetaAdNode resolves parent CAMPAIGN_PAUSED instead of ACTIVE", () => {
  const item = auditMetaAdNode(
    {
      id: "ad-999",
      name: "video iab 2",
      effective_status: "ACTIVE",
      status: "ACTIVE",
      campaign: {
        id: "camp-1",
        name: "Nova campanha de Vendas",
        effective_status: "PAUSED",
      },
      creative: {
        id: "cr-1",
        object_story_spec: {
          link_data: {
            link: "https://livro.iabfapegma.com.br/",
          },
        },
      },
    },
    false,
  );
  assert.equal(item.effectiveStatus, "CAMPAIGN_PAUSED");
});
