import assert from "node:assert/strict";
import test from "node:test";
import { normalizePayload, shouldDispatchMetaPurchase } from "@/lib/webhooks/normalize";
import {
  buildPurchaseCapiPayload,
  isFunnelTestOrder,
  resolvePurchaseEventTime,
  selectAuthorizedPixelsForOrder,
  type PurchasePixelCandidate,
} from "@/lib/webhooks/purchase-capi";
import {
  extractAttributionContextToken,
  stripAttributionContextToken,
} from "@/lib/tracking/sck";

const DASH_A = "dash-aaa";
const DASH_B = "dash-bbb";

function makePixel(overrides: Partial<PurchasePixelCandidate> = {}): PurchasePixelCandidate {
  return {
    id: "px-1",
    pixel_id: "111222333444555",
    access_token: "tok-prod-1",
    product_name: null,
    test_event_code: null,
    dashboard_id: DASH_A,
    delivery_method: "both",
    purchase_send_mode: "approved_only",
    purchase_value_mode: "sale_value",
    is_dedicated_test: false,
    status: "active",
    ...overrides,
  };
}

test("1. Código TEST salvo no pixel de produção NUNCA bloqueia, altera ou redireciona vendas reais", () => {
  const prodPixelWithLeftoverTestCode = makePixel({
    id: "px-prod",
    test_event_code: "TEST3223", // legacy leftover code
    is_dedicated_test: false,
  });
  const dedicatedTestPixel = makePixel({
    id: "px-dedicated-test",
    pixel_id: "999888777666555",
    test_event_code: "TEST9999",
    is_dedicated_test: true,
  });

  // REAL production purchase MUST go to prodPixelWithLeftoverTestCode WITHOUT test_event_code
  const realSel = selectAuthorizedPixelsForOrder({
    pixels: [prodPixelWithLeftoverTestCode, dedicatedTestPixel],
    orderProductName: "Cavando o Poço em Tempo de Crise",
    resolvedDashboardId: DASH_A,
    isTestOrder: false,
  });
  assert.equal(realSel.kind, "selected");
  if (realSel.kind === "selected") {
    assert.deepEqual(realSel.pixels.map((p) => p.id), ["px-prod"]);
  }

  const realPayload = buildPurchaseCapiPayload({
    order: {
      externalOrderId: "HP-REAL-1",
      productName: "Cavando o Poço em Tempo de Crise",
      grossAmount: 27.9,
      netAmount: 23.4,
      occurredAt: "2026-12-26T12:00:00Z",
    },
    pixel: prodPixelWithLeftoverTestCode,
    isTestOrder: false,
    emailHash: "a".repeat(64),
    verifiedContext: {
      source_url: "https://cavandoopoco.vercel.app/?utm_source=FB&email=buyer@example.com",
      user_agent: "Mozilla/5.0",
      client_ip_address: "203.0.113.5",
      fbp: "fb.1.1700000000.123456",
      fbc: "fb.1.1700000000.click123",
    },
    nowSec: Math.floor(Date.parse("2026-12-26T12:05:00Z") / 1000),
  }) as { test_event_code?: string; data: Array<Record<string, unknown>> };

  assert.equal(realPayload.test_event_code, undefined, "Venda real NUNCA pode incluir test_event_code");
  const ev = realPayload.data[0];
  assert.equal(ev.event_name, "Purchase");
  assert.equal(ev.event_id, "rrbfy_HP-REAL-1");
  assert.equal(ev.event_source_url, "https://cavandoopoco.vercel.app/?utm_source=FB");
  assert.deepEqual((ev.custom_data as { value: number }).value, 27.9);
  const ud = ev.user_data as Record<string, unknown>;
  assert.equal(ud.fbp, "fb.1.1700000000.123456");
  assert.equal(ud.fbc, "fb.1.1700000000.click123");
  assert.equal(ud.client_ip_address, "203.0.113.5");
  assert.equal(ud.client_user_agent, "Mozilla/5.0");

  // Synthetic test order ONLY goes to dedicated test pixel WITH test_event_code
  const testSel = selectAuthorizedPixelsForOrder({
    pixels: [prodPixelWithLeftoverTestCode, dedicatedTestPixel],
    orderProductName: "Produto Teste",
    resolvedDashboardId: DASH_A,
    isTestOrder: true,
  });
  assert.equal(testSel.kind, "selected");
  if (testSel.kind === "selected") {
    assert.deepEqual(testSel.pixels.map((p) => p.id), ["px-dedicated-test"]);
  }
  const testPayload = buildPurchaseCapiPayload({
    order: {
      externalOrderId: "HP-TEST-1",
      productName: "Produto Teste",
      grossAmount: 0,
      netAmount: 0,
      occurredAt: null,
    },
    pixel: dedicatedTestPixel,
    isTestOrder: true,
  }) as { test_event_code?: string };
  assert.equal(testPayload.test_event_code, "TEST9999");
});

test("2. Isolamento entre dashboards, match por produto/contexto e bloqueio de ambiguidade", () => {
  const px1 = makePixel({ id: "px-1", dashboard_id: DASH_A, product_name: null });
  const px2 = makePixel({ id: "px-2", pixel_id: "222333444555666", dashboard_id: DASH_A, product_name: null });
  const pxProd = makePixel({ id: "px-ebook", pixel_id: "333444555666777", dashboard_id: DASH_A, product_name: "Livro Digital" });
  const pxOtherDash = makePixel({ id: "px-other", pixel_id: "444555666777888", dashboard_id: DASH_B, product_name: null });

  // Ambiguous: 2 blank-product pixels in same dashboard with no product or verified context
  const amb = selectAuthorizedPixelsForOrder({
    pixels: [px1, px2, pxOtherDash],
    orderProductName: "Produto Desconhecido",
    resolvedDashboardId: DASH_A,
    isTestOrder: false,
  });
  assert.equal(amb.kind, "ambiguous");

  // Disambiguated by verified server-side context token (`rctx_...`)
  const ctxMatch = selectAuthorizedPixelsForOrder({
    pixels: [px1, px2, pxOtherDash],
    orderProductName: "Produto Desconhecido",
    resolvedDashboardId: DASH_A,
    isTestOrder: false,
    verifiedContextPixelConfigId: "px-2",
  });
  assert.equal(ctxMatch.kind, "selected");
  if (ctxMatch.kind === "selected") {
    assert.deepEqual(ctxMatch.pixels.map((p) => p.id), ["px-2"]);
    assert.equal(ctxMatch.reason, "context_match");
  }

  // Disambiguated by explicit product_name match
  const prodMatch = selectAuthorizedPixelsForOrder({
    pixels: [px1, px2, pxProd, pxOtherDash],
    orderProductName: "livro digital",
    resolvedDashboardId: DASH_A,
    isTestOrder: false,
  });
  assert.equal(prodMatch.kind, "selected");
  if (prodMatch.kind === "selected") {
    assert.deepEqual(prodMatch.pixels.map((p) => p.id), ["px-ebook"]);
  }

  // Never matches pixels from another dashboard
  const wrongDash = selectAuthorizedPixelsForOrder({
    pixels: [pxOtherDash],
    orderProductName: "Livro Digital",
    resolvedDashboardId: DASH_A,
    isTestOrder: false,
  });
  assert.equal(wrongDash.kind, "none");
});

test("3. PIX pendente, reembolso, disputa e chargeback NUNCA disparam Purchase e preservam rctx_", () => {
  const baseHotmart = (event: string, status: string) => ({
    event,
    data: {
      product: { id: 109117554, name: "Cavando o Poço" },
      buyer: { email: "comprador@example.com" },
      purchase: {
        transaction: "HP9988776655",
        status,
        price: { value: 27.9 },
        payment: { type: "PIX" },
        origin: {
          sck: "FB|Camp|111|Set|222|Ad|333|Feed",
          src: "lp_claudio2_hero~rctx_11112222333344445555",
        },
      },
    },
  });

  const pixPending = normalizePayload("hotmart", baseHotmart("PURCHASE_BILLET_PRINTED", "WAITING_PAYMENT"));
  assert.ok(pixPending);
  assert.equal(pixPending.status, "pending");
  assert.equal(shouldDispatchMetaPurchase("hotmart", pixPending), false);
  assert.equal(extractAttributionContextToken(pixPending.sck, pixPending.xcod, pixPending.utmSource), null);
  assert.equal(stripAttributionContextToken("lp_claudio2_hero~rctx_11112222333344445555"), "lp_claudio2_hero");
  assert.equal(stripAttributionContextToken("rctx_11112222333344445555"), null);

  const refunded = normalizePayload("hotmart", baseHotmart("PURCHASE_REFUNDED", "REFUNDED"));
  assert.equal(refunded?.status, "refunded");
  assert.equal(shouldDispatchMetaPurchase("hotmart", refunded!), false);

  const disputed = normalizePayload("hotmart", baseHotmart("PURCHASE_PROTEST", "DISPUTE"));
  assert.equal(disputed?.status, "disputed");
  assert.equal(shouldDispatchMetaPurchase("hotmart", disputed!), false);

  const chargeback = normalizePayload("hotmart", baseHotmart("PURCHASE_CHARGEBACK", "CHARGEBACK"));
  assert.equal(chargeback?.status, "chargeback");
  assert.equal(shouldDispatchMetaPurchase("hotmart", chargeback!), false);

  const approved = normalizePayload("hotmart", baseHotmart("PURCHASE_APPROVED", "APPROVED"));
  assert.equal(approved?.status, "approved");
  assert.equal(shouldDispatchMetaPurchase("hotmart", approved!), true);
  assert.equal(isFunnelTestOrder(approved!), false);
  assert.equal(approved?.contextToken, "rctx_11112222333344445555");
  assert.equal(approved?.utmSource, "FB");

  // When origin.src contains ONLY rctx_... and no UTMs are present, contextToken is extracted and utmSource stays null
  const noUtmWithCtx = normalizePayload("hotmart", {
    event: "PURCHASE_APPROVED",
    data: {
      product: { id: 109117554, name: "Cavando o Poço" },
      buyer: { email: "comprador@example.com" },
      purchase: {
        transaction: "HP9988776656",
        status: "APPROVED",
        price: { value: 27.9 },
        payment: { type: "PIX" },
        origin: { src: "rctx_11112222333344445555" },
      },
    },
  });
  assert.equal(noUtmWithCtx?.contextToken, "rctx_11112222333344445555");
  assert.equal(noUtmWithCtx?.utmSource, null);

  // Commission-only mode uses netAmount
  const commPayload = buildPurchaseCapiPayload({
    order: { externalOrderId: "HP1", productName: "P", grossAmount: 27.9, netAmount: 22.1, occurredAt: null },
    pixel: makePixel({ purchase_value_mode: "commission_only" }),
    isTestOrder: false,
  }) as { data: Array<{ custom_data: { value: number } }> };
  assert.equal(commPayload.data[0].custom_data.value, 22.1);

  // Old transaction timestamps > 7 days MUST NOT be forged to nowSec (Correction 7)
  const nowSec = Math.floor(Date.parse("2026-12-26T12:00:00Z") / 1000);
  assert.equal(resolvePurchaseEventTime("2026-12-01T12:00:00Z", nowSec), null);
  assert.equal(
    buildPurchaseCapiPayload({
      order: {
        externalOrderId: "HP_OLD",
        productName: "P",
        grossAmount: 27.9,
        netAmount: 22.1,
        occurredAt: "2026-12-01T12:00:00Z",
      },
      pixel: makePixel(),
      isTestOrder: false,
      nowSec,
    }),
    null,
  );
  assert.equal(
    resolvePurchaseEventTime("2026-12-25T12:00:00Z", nowSec),
    Math.floor(Date.parse("2026-12-25T12:00:00Z") / 1000),
  );
});
