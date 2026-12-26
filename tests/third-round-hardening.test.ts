import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { savePixelSecrets } from "@/lib/tracking/pixel-secrets";
import { buildUniversalPixelScript } from "@/lib/tracking/universal-pixel";
import { UTM_SCRIPT } from "@/lib/tracking/utm-script-source";
import {
  buildPurchaseCapiPayload,
  selectAuthorizedPixelsForOrder,
} from "@/lib/webhooks/purchase-capi";
import { normalizePayload, shouldDispatchMetaPurchase } from "@/lib/webhooks/normalize";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    size: () => map.size,
  };
}

function makeFakeDocument(initialCookie = "", links: string[] = []) {
  const anchors = links.map((href) => {
    let cur = href;
    return {
      getAttribute: (name: string) => (name === "href" ? cur : null),
      setAttribute: (name: string, val: string) => {
        if (name === "href") cur = val;
      },
      get href() {
        return cur;
      },
    };
  });
  let cookieJar = initialCookie;
  return {
    readyState: "complete",
    get cookie() {
      return cookieJar;
    },
    set cookie(val: string) {
      const pair = val.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq === -1) return;
      const name = pair.slice(0, eq).trim();
      const parts = cookieJar
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith(`${name}=`));
      parts.push(pair.trim());
      cookieJar = parts.join("; ");
    },
    documentElement: {},
    createElement: () => ({}),
    getElementsByTagName: () => [{ parentNode: { insertBefore: () => {} } }],
    querySelectorAll: (sel: string) => (sel === "a[href]" ? anchors : []),
    addEventListener: () => {},
    anchors,
  };
}

function makePixelScript(configId: string, pixelIds: string[], requireConsent = false) {
  return buildUniversalPixelScript({
    configId,
    pixelIds,
    mode: "both",
    endpoint: `https://preview.vercel.app/api/pixel.js?id=${configId}`,
    installToken: `tok_${configId}`,
    capiEnabled: true,
    allowedDomains: ["loja.vercel.app"],
    requireConsent,
    icEnabled: true,
    icRuleType: "contains_text",
    icTexts: ["comprar"],
    leadEnabled: false,
    leadRuleType: "form_submit",
    leadRuleValue: "",
    atcEnabled: false,
    atcRuleType: "css_selector",
    atcRuleValue: "",
  });
}

function makeBaseEnv(search: string, links: string[] = []) {
  let uuidCounter = 0;
  let currentHref = `https://loja.vercel.app/${search}`;
  let currentSearch = search;
  const sessionStorage = makeMemoryStorage();
  const localStorage = makeMemoryStorage();
  const doc = makeFakeDocument("", links);
  const fetched: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fbqCalls: unknown[][] = [];

  const windowObj: Record<string, unknown> = {
    location: {
      get href() {
        return currentHref;
      },
      hostname: "loja.vercel.app",
      pathname: "/",
      get search() {
        return currentSearch;
      },
      origin: "https://loja.vercel.app",
      protocol: "https:",
    },
    history: {
      replaceState: (_s: unknown, _t: string, nextUrl: string) => {
        currentHref = `https://loja.vercel.app${nextUrl}`;
        currentSearch = nextUrl.includes("?") ? `?${nextUrl.split("?")[1]}` : "";
      },
    },
    fbq: (...args: unknown[]) => fbqCalls.push(args),
    addEventListener: () => {},
    crypto: {
      randomUUID: () => {
        uuidCounter += 1;
        return `${String(uuidCounter).padStart(8, "0")}-aaaa-4bbb-8ccc-111122223333`;
      },
    },
  };

  return {
    windowObj,
    doc,
    sessionStorage,
    localStorage,
    fetched,
    fbqCalls,
    getHref: () => currentHref,
    getSearch: () => currentSearch,
  };
}

test("Cenários 1, 2 e 7: UTM antes do Pixel e Pixel antes da UTM geram o MESMO contextToken no CAPI e no checkout", () => {
  const checkoutUrl = "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10";
  const search = "?utm_source=FB&utm_campaign=Camp1&fbclid=CLICK_1";

  // Ordem A: UTM primeiro, Pixel depois
  const envA = makeBaseEnv(search, [checkoutUrl]);
  const ctxA = vm.createContext({
    window: envA.windowObj,
    document: envA.doc,
    sessionStorage: envA.sessionStorage,
    localStorage: envA.localStorage,
    history: envA.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      envA.fetched.push({ url, body: JSON.parse(init?.body ?? "{}") });
      return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
    },
    console: { warn: () => {}, info: () => {} },
  });
  vm.runInContext(UTM_SCRIPT, ctxA);
  vm.runInContext(makePixelScript("cfg-A", ["1111111111"]), ctxA);
  const checkoutCtxA = new URL(envA.doc.anchors[0].href).searchParams.get("rrbfy_ctx");
  const serverCtxA = envA.fetched[0]?.body.contextToken;
  assert.ok(checkoutCtxA && serverCtxA);
  assert.equal(checkoutCtxA, serverCtxA, "UTM→Pixel deve compartilhar exatamente o mesmo contextToken");

  // Ordem B: Pixel primeiro, UTM depois
  const envB = makeBaseEnv(search, [checkoutUrl]);
  const ctxB = vm.createContext({
    window: envB.windowObj,
    document: envB.doc,
    sessionStorage: envB.sessionStorage,
    localStorage: envB.localStorage,
    history: envB.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      envB.fetched.push({ url, body: JSON.parse(init?.body ?? "{}") });
      return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
    },
    console: { warn: () => {}, info: () => {} },
  });
  vm.runInContext(makePixelScript("cfg-B", ["2222222222"]), ctxB);
  vm.runInContext(UTM_SCRIPT, ctxB);
  const checkoutCtxB = new URL(envB.doc.anchors[0].href).searchParams.get("rrbfy_ctx");
  const serverCtxB = envB.fetched[0]?.body.contextToken;
  assert.ok(checkoutCtxB && serverCtxB);
  assert.equal(checkoutCtxB, serverCtxB, "Pixel→UTM deve compartilhar exatamente o mesmo contextToken");
});

test("Cenários 3 e 8: Dois pixels na mesma página compartilham contexto da campanha atual e nova campanha rotaciona sem contexto antigo", () => {
  const env = makeBaseEnv("?utm_source=FB&utm_campaign=CampOld", [
    "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10",
  ]);
  const ctx = vm.createContext({
    window: env.windowObj,
    document: env.doc,
    sessionStorage: env.sessionStorage,
    localStorage: env.localStorage,
    history: env.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      env.fetched.push({ url, body: JSON.parse(init?.body ?? "{}") });
      return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
    },
    console: { warn: () => {}, info: () => {} },
  });

  vm.runInContext(makePixelScript("cfg-1", ["1111111111"]), ctx);
  vm.runInContext(makePixelScript("cfg-2", ["2222222222"]), ctx);

  const tok1 = env.fetched[0]?.body.contextToken;
  const tok2 = env.fetched[1]?.body.contextToken;
  assert.ok(tok1 && tok2);
  assert.equal(tok1, tok2);

  // Nova visita com nova campanha deve rotacionar o token (sem reaproveitar o contexto antigo)
  const env2 = makeBaseEnv("?utm_source=FB&utm_campaign=CampNEW");
  let env2Counter = 50;
  (env2.windowObj.crypto as { randomUUID: () => string }).randomUUID = () => {
    env2Counter += 1;
    return `${String(env2Counter).padStart(8, "0")}-aaaa-4bbb-8ccc-999988887777`;
  };
  env2.sessionStorage.setItem("rrbfy_ctx_v3", String(tok1));
  env2.sessionStorage.setItem("rrbfy_ctx_camp_v3", "utm_source=FB&utm_campaign=CampOld");
  const ctx2 = vm.createContext({
    window: env2.windowObj,
    document: env2.doc,
    sessionStorage: env2.sessionStorage,
    localStorage: env2.localStorage,
    history: env2.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      env2.fetched.push({ url, body: JSON.parse(init?.body ?? "{}") });
      return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
    },
    console: { warn: () => {}, info: () => {} },
  });
  vm.runInContext(makePixelScript("cfg-1", ["1111111111"]), ctx2);
  assert.notEqual(env2.fetched[0]?.body.contextToken, tok1);
});

test("Cenários 4 e 5: Sessão de teste direcionada ao 2º script não é consumida pelo 1º e primeiro PageView vai SÓ ao Pixel autorizado", async () => {
  const search = "?rrbfy_ts=rrbfy_ts_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&rrbfy_ts_for=cfg-2";
  const env = makeBaseEnv(search);

  let resolveScriptLoaded!: (val: unknown) => void;
  const scriptLoadedPromise = new Promise((res) => {
    resolveScriptLoaded = res;
  });

  const ctx = vm.createContext({
    window: env.windowObj,
    document: env.doc,
    sessionStorage: env.sessionStorage,
    localStorage: env.localStorage,
    history: env.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      const parsed = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
      env.fetched.push({ url, body: parsed });
      if (parsed.eventName === "ScriptLoaded") {
        return scriptLoadedPromise;
      }
      return Promise.resolve({
        json: () => Promise.resolve({ ok: true, status: "accepted", sessionPixelId: "2222222222" }),
      });
    },
    console: { warn: () => {}, info: () => {} },
  });

  // 1º script (cfg-1) NÃO é o alvo da sessão: não pode remover rrbfy_ts da URL!
  vm.runInContext(makePixelScript("cfg-1", ["1111111111"]), ctx);
  assert.equal(env.getHref().includes("rrbfy_ts="), true, "cfg-1 não pode consumir params de cfg-2");

  // 2º script (cfg-2) possui 2 pixels (2222222222 e 3333333333): antes da resposta do servidor, NENHUM fbq deve rodar!
  const beforeCfg2 = env.fbqCalls.length;
  vm.runInContext(makePixelScript("cfg-2", ["2222222222", "3333333333"]), ctx);
  assert.equal(env.fbqCalls.length, beforeCfg2, "fbq não pode disparar antes de resolver sessionPixelId");
  assert.equal(env.getHref().includes("rrbfy_ts="), false, "cfg-2 deve remover params da URL");

  // Servidor confirma que a sessão pertence APENAS ao Pixel 2222222222
  resolveScriptLoaded({
    json: () => Promise.resolve({ ok: true, status: "recorded", sessionPixelId: "2222222222" }),
  });
  await new Promise((r) => setTimeout(r, 20));

  const cfg2Inits = env.fbqCalls.filter((c) => c[0] === "init");
  const cfg2Tracks = env.fbqCalls.filter((c) => c[0] === "trackSingle");
  assert.equal(cfg2Inits.some((c) => c[1] === "2222222222"), true);
  assert.equal(cfg2Inits.some((c) => c[1] === "3333333333"), false, "3333333333 nunca pode ser inicializado na sessão");
  assert.equal(cfg2Tracks.some((c) => c[1] === "2222222222" && c[2] === "PageView"), true);
  assert.equal(cfg2Tracks.some((c) => c[1] === "3333333333"), false, "3333333333 nunca pode receber PageView da sessão");
});

test("Cenário 6: Sessão encerrada ou expirada é limpa e NÃO reenvia o evento como produção", async () => {
  const env = makeBaseEnv("?rrbfy_ts=rrbfy_ts_deadbeefdeadbeefdeadbeefdeadbeefdead&rrbfy_ts_for=cfg-X");
  const ctx = vm.createContext({
    window: env.windowObj,
    document: env.doc,
    sessionStorage: env.sessionStorage,
    localStorage: env.localStorage,
    history: env.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      env.fetched.push({ url, body: JSON.parse(init?.body ?? "{}") });
      return Promise.resolve({
        json: () =>
          Promise.resolve({
            ok: false,
            error: "invalid_test_session",
            sessionStatus: "expired",
          }),
      });
    },
    console: { warn: () => {}, info: () => {} },
  });

  vm.runInContext(makePixelScript("cfg-X", ["4444444444"]), ctx);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(env.sessionStorage.getItem("rrbfy_test_session_cfg-X"), null);
  const prodResends = env.fetched.filter((f) => !f.body.testSession);
  assert.equal(prodResends.length, 0, "Evento de sessão expirada não pode ser reenviado como produção");
});

test("Cenários 9 e 10: Segurança efetiva de tokens (migration 015) e falha explícita de savePixelSecrets", async () => {
  const mig015 = readFileSync("supabase/migrations/015_third_round_hardening.sql", "utf8");
  assert.match(mig015, /DROP CONSTRAINT/);
  assert.match(mig015, /REVOKE ALL ON public\.pixels_config FROM PUBLIC, anon, authenticated/);
  assert.match(mig015, /REVOKE ALL ON public\.pixel_secrets FROM PUBLIC, anon, authenticated/);
  assert.match(mig015, /'validated_pixel_ids'/);

  const failedSave = await savePixelSecrets(
    {
      pixelConfigId: "cfg-1",
      userId: "user-1",
      sharedAccessToken: "synthetic-tok",
      pixelCredentials: [],
    },
    async () => ({ error: { code: "42501" } }),
  );
  assert.equal(failedSave.saved, false);
  assert.equal(failedSave.mode, "failed");
  assert.equal(failedSave.errorCode, "42501");

  const integrationsRoute = readFileSync("src/app/api/integrations/route.ts", "utf8");
  assert.match(integrationsRoute, /if \(hasAnySecretToSave && !secretRes\.saved\)/);
  assert.match(integrationsRoute, /if \(secretChanged && !secretRes\.saved\)/);
  assert.match(integrationsRoute, /clear_access_token/);
});

test("Cenário 11: Consentimento negado bloqueia UTM/storage/cookie/Pixel; concedido libera e revogado interrompe tudo", () => {
  const env = makeBaseEnv("?utm_source=FB&utm_campaign=C1&fbclid=FB_CONSENT_1", [
    "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10",
  ]);
  env.windowObj.__rrbfyConsentRequired = true;

  const ctx = vm.createContext({
    window: env.windowObj,
    document: env.doc,
    sessionStorage: env.sessionStorage,
    localStorage: env.localStorage,
    history: env.windowObj.history,
    URL,
    URLSearchParams,
    fetch: (url: string, init?: { body?: string }) => {
      env.fetched.push({ url, body: JSON.parse(init?.body ?? "{}") });
      return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
    },
    console: { warn: () => {}, info: () => {} },
  });

  vm.runInContext(UTM_SCRIPT, ctx);
  vm.runInContext(makePixelScript("cfg-c1", ["5555555555"], true), ctx);
  vm.runInContext(makePixelScript("cfg-c2", ["6666666666"], true), ctx);

  // Negado: nada gravado, nada propagado, nada enviado
  assert.equal(env.doc.cookie.includes("_fbc="), false);
  assert.equal(env.localStorage.size(), 0);
  assert.equal(env.doc.anchors[0].href.includes("rrbfy_ctx"), false);
  assert.equal(env.fetched.length, 0);

  // Concedido: sincroniza UTM + ambos os pixels
  const api = env.windowObj.RRBFY as {
    setConsent: (g: boolean) => void;
    track: (ev: string) => string | null;
    decorateUrl: (u: string) => string;
  };
  api.setConsent(true);
  assert.equal(env.doc.cookie.includes("FB_CONSENT_1"), true);
  assert.equal(env.doc.anchors[0].href.includes("rrbfy_ctx="), true);
  assert.equal(env.fetched.length, 2, "Ambos os pixels devem disparar PageView após setConsent(true)");

  // Revogado: interrompe coleta e propagação imediatamente
  api.setConsent(false);
  const countAfterRevoke = env.fetched.length;
  assert.equal(api.track("InitiateCheckout"), null);
  assert.equal(env.fetched.length, countAfterRevoke);
  assert.equal(
    api.decorateUrl("https://pay.hotmart.com/G109117554G?off=4suwwxr5").includes("rrbfy_ctx"),
    false,
  );
});

test("Cenário 12: Preservação dos fluxos PIX pendente, pagamento aprovado e reembolso", () => {
  const basePix = normalizePayload("hotmart", {
    event: "PURCHASE_BILLET_PRINTED",
    data: {
      purchase: { transaction: "HP_PIX_1", status: "WAITING_PAYMENT", price: { value: 27.9 } },
      product: { name: "Curso" },
    },
  });
  const baseApproved = normalizePayload("hotmart", {
    event: "PURCHASE_APPROVED",
    data: {
      purchase: {
        transaction: "HP_OK_1",
        status: "APPROVED",
        approved_date: Date.now(),
        price: { value: 27.9 },
      },
      product: { name: "Curso" },
    },
  });
  const baseRefund = normalizePayload("hotmart", {
    event: "PURCHASE_REFUNDED",
    data: {
      purchase: { transaction: "HP_REF_1", status: "REFUNDED", price: { value: 27.9 } },
      product: { name: "Curso" },
    },
  });

  assert.equal(shouldDispatchMetaPurchase("hotmart", basePix!), false);
  assert.equal(shouldDispatchMetaPurchase("hotmart", baseApproved!), true);
  assert.equal(shouldDispatchMetaPurchase("hotmart", baseRefund!), false);

  const sel = selectAuthorizedPixelsForOrder({
    pixels: [
      {
        id: "px-prod",
        pixel_id: "7777777777",
        access_token: "tok",
        product_name: "Curso",
        test_event_code: null,
        dashboard_id: "dash-1",
        delivery_method: "both",
        purchase_value_mode: "sale_value",
        is_dedicated_test: false,
        status: "active",
      },
    ],
    orderProductName: "Curso",
    resolvedDashboardId: "dash-1",
    isTestOrder: false,
  });
  assert.equal(sel.kind, "selected");
  const payload = buildPurchaseCapiPayload({
    order: baseApproved!,
    pixel: { purchase_value_mode: "sale_value", is_dedicated_test: false, test_event_code: null },
    isTestOrder: false,
  });
  assert.ok(payload);
});
