import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { buildUniversalPixelScript } from "@/lib/tracking/universal-pixel";
import { UTM_SCRIPT } from "@/lib/tracking/utm-script-source";
import {
  resolveAttributionContextForOrder,
  type PurchasePixelCandidate,
} from "@/lib/webhooks/purchase-capi";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    size: () => map.size,
  };
}

function makeFakeDocument(links: string[] = []) {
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
  let cookieJar = "";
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

test("Bloqueio 1: integrations/route.ts usa RPCs atômicas server-side e migration 016 protege connection_status", () => {
  const mig016 = readFileSync("supabase/migrations/016_atomic_pixel_persistence.sql", "utf8");
  assert.match(mig016, /'connection_status'/);
  assert.match(mig016, /CREATE OR REPLACE FUNCTION public\.rrbfy_create_pixel_atomic/);
  assert.match(mig016, /CREATE OR REPLACE FUNCTION public\.rrbfy_update_pixel_atomic/);
  assert.match(mig016, /REVOKE INSERT, UPDATE ON public\.pixels_config/);
  assert.match(mig016, /GRANT EXECUTE ON FUNCTION public\.rrbfy_create_pixel_atomic.*TO service_role/);

  const route = readFileSync("src/app/api/integrations/route.ts", "utf8");
  assert.match(route, /admin\.rpc\("rrbfy_create_pixel_atomic"/);
  assert.match(route, /admin\.rpc\("rrbfy_update_pixel_atomic"/);
  assert.equal(route.includes('.from("pixels_config")\n      .insert('), false);
});

test("Bloqueio 2: resolveAttributionContextForOrder resolve deterministicamente múltiplos pixels compartilhando context_token", () => {
  const pxA: PurchasePixelCandidate = {
    id: "px-a",
    pixel_id: "1111111111",
    access_token: "tok-a",
    product_name: "Produto A",
    test_event_code: null,
    dashboard_id: "dash-1",
    delivery_method: "both",
    is_dedicated_test: false,
    status: "active",
  };
  const pxB: PurchasePixelCandidate = {
    id: "px-b",
    pixel_id: "2222222222",
    access_token: "tok-b",
    product_name: "Produto B",
    test_event_code: null,
    dashboard_id: "dash-1",
    delivery_method: "both",
    is_dedicated_test: false,
    status: "active",
  };
  const pxBlank1: PurchasePixelCandidate = { ...pxA, id: "px-d1", product_name: null };
  const pxBlank2: PurchasePixelCandidate = { ...pxB, id: "px-d2", product_name: null };
  const future = new Date(Date.now() + 3600_000).toISOString();
  const past = new Date(Date.now() - 3600_000).toISOString();

  // Dois pixels com produtos distintos: seleciona exatamente o do produto pedido
  const exact = resolveAttributionContextForOrder({
    rows: [
      { pixel_config_id: "px-a", source_url: "https://a.example/", expires_at: future },
      { pixel_config_id: "px-b", source_url: "https://b.example/", expires_at: future },
    ],
    pixels: [pxA, pxB],
    orderProductName: "Produto B",
    resolvedDashboardId: "dash-1",
  });
  assert.equal(exact.kind, "resolved");
  if (exact.kind === "resolved") {
    assert.equal(exact.pixelConfigId, "px-b");
    assert.equal(exact.context.source_url, "https://b.example/");
  }

  // Dois pixels sem produto específico: sinaliza ambiguidade explicitamente
  const amb = resolveAttributionContextForOrder({
    rows: [
      { pixel_config_id: "px-d1", source_url: "https://d1.example/", expires_at: future },
      { pixel_config_id: "px-d2", source_url: "https://d2.example/", expires_at: future },
    ],
    pixels: [pxBlank1, pxBlank2],
    orderProductName: "Qualquer",
    resolvedDashboardId: "dash-1",
  });
  assert.equal(amb.kind, "ambiguous");

  // Contexto expirado é ignorado
  const exp = resolveAttributionContextForOrder({
    rows: [{ pixel_config_id: "px-a", source_url: "https://a.example/", expires_at: past }],
    pixels: [pxA],
    orderProductName: "Produto A",
    resolvedDashboardId: "dash-1",
  });
  assert.equal(exp.kind, "none");

  const webhook = readFileSync("src/app/api/webhooks/[platform]/route.ts", "utf8");
  assert.equal(
    webhook.includes('.from("tracking_attribution_contexts")') &&
      webhook.includes("resolveAttributionContextForOrder"),
    true,
  );
  assert.equal(
    /tracking_attribution_contexts[\s\S]{0,400}\.maybeSingle\(\)/.test(webhook),
    false,
    "webhook não pode mais usar .maybeSingle() em tracking_attribution_contexts",
  );
});

test("Bloqueio 3: sessão restaurada revalida no servidor, encerrada bloqueia produção, outro script é suprimido e fila limpa na revogação", async () => {
  // 3a: sessão restaurada com pixelId preenchido NÃO dispara antes da revalidação do servidor
  const sessionStorage = makeMemoryStorage();
  sessionStorage.setItem(
    "rrbfy_test_session_cfg-rest",
    JSON.stringify({
      key: "rrbfy_ts_cccccccccccccccccccccccccccccccccccccccc",
      exp: Date.now() + 60_000,
      configId: "cfg-rest",
      pixelId: "1111111111",
    }),
  );
  const fbqCalls: unknown[][] = [];
  const fetched: Array<{ body: Record<string, unknown> }> = [];
  let resolveReval!: (v: unknown) => void;
  const revalPromise = new Promise((r) => {
    resolveReval = r;
  });

  const win: Record<string, unknown> = {
    location: {
      href: "https://loja.vercel.app/",
      hostname: "loja.vercel.app",
      pathname: "/",
      search: "",
      origin: "https://loja.vercel.app",
      protocol: "https:",
    },
    fbq: (...args: unknown[]) => fbqCalls.push(args),
    addEventListener: () => {},
  };

  vm.runInContext(
    makePixelScript("cfg-rest", ["1111111111", "2222222222"]),
    vm.createContext({
      window: win,
      document: makeFakeDocument(),
      sessionStorage,
      localStorage: makeMemoryStorage(),
      history: { replaceState: () => {} },
      URL,
      URLSearchParams,
      fetch: (_u: string, init?: { body?: string }) => {
        const b = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
        fetched.push({ body: b });
        if (b.eventName === "ScriptLoaded") return revalPromise;
        return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
      },
      console: { warn: () => {}, info: () => {} },
    }),
  );

  // Antes da revalidação do servidor: ZERO chamadas fbq!
  assert.equal(fbqCalls.length, 0);

  // Servidor responde que a sessão foi ENCERRADA → próximos cliques NÃO podem virar produção
  resolveReval({
    json: () =>
      Promise.resolve({ ok: false, error: "invalid_test_session", sessionStatus: "ended" }),
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fbqCalls.length, 0);
  const api = win.RRBFY as { track: (e: string) => string | null };
  assert.equal(api.track("InitiateCheckout"), null);

  // 3b: outro script instalado durante sessão isolada NÃO dispara eventos de produção
  const otherFbq: unknown[][] = [];
  const otherFetch: unknown[] = [];
  vm.runInContext(
    makePixelScript("cfg-other", ["9999999999"]),
    vm.createContext({
      window: {
        location: {
          href: "https://loja.vercel.app/?rrbfy_ts=rrbfy_ts_dddddddddddddddddddddddddddddddddddddddd&rrbfy_ts_for=cfg-target",
          hostname: "loja.vercel.app",
          pathname: "/",
          search: "?rrbfy_ts=rrbfy_ts_dddddddddddddddddddddddddddddddddddddddd&rrbfy_ts_for=cfg-target",
          origin: "https://loja.vercel.app",
          protocol: "https:",
        },
        fbq: (...args: unknown[]) => otherFbq.push(args),
        addEventListener: () => {},
      },
      document: makeFakeDocument(),
      sessionStorage: makeMemoryStorage(),
      localStorage: makeMemoryStorage(),
      history: { replaceState: () => {} },
      URL,
      URLSearchParams,
      fetch: (u: string) => {
        otherFetch.push(u);
        return Promise.resolve({ json: () => Promise.resolve({}) });
      },
      console: { warn: () => {}, info: () => {} },
    }),
  );
  assert.equal(otherFbq.length, 0);
  assert.equal(otherFetch.length, 0);

  // 3c: fila pendingTestEvents é descartada se consentimento for revogado antes da resposta do servidor
  let resolvePending!: (v: unknown) => void;
  const pendingPromise = new Promise((r) => {
    resolvePending = r;
  });
  const consentFbq: unknown[][] = [];
  const consentWin: Record<string, unknown> = {
    location: {
      href: "https://loja.vercel.app/?rrbfy_ts=rrbfy_ts_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&rrbfy_ts_for=cfg-q",
      hostname: "loja.vercel.app",
      pathname: "/",
      search: "?rrbfy_ts=rrbfy_ts_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&rrbfy_ts_for=cfg-q",
      origin: "https://loja.vercel.app",
      protocol: "https:",
    },
    fbq: (...args: unknown[]) => consentFbq.push(args),
    addEventListener: () => {},
  };
  vm.runInContext(
    makePixelScript("cfg-q", ["5555555555"]),
    vm.createContext({
      window: consentWin,
      document: makeFakeDocument(),
      sessionStorage: makeMemoryStorage(),
      localStorage: makeMemoryStorage(),
      history: { replaceState: () => {} },
      URL,
      URLSearchParams,
      fetch: (_u: string, init?: { body?: string }) => {
        const b = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
        if (b.eventName === "ScriptLoaded") return pendingPromise;
        return Promise.resolve({ json: () => Promise.resolve({}) });
      },
      console: { warn: () => {}, info: () => {} },
    }),
  );
  (consentWin.RRBFY as { setConsent: (g: boolean) => void }).setConsent(false);
  resolvePending({ json: () => Promise.resolve({ ok: true, sessionPixelId: "5555555555" }) });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(consentFbq.length, 0, "Fila pendente não pode disparar após revogação do consentimento");
});

test("Bloqueio 4: revogação de consentimento remove rrbfy_ctx, fbclid e src=rctx_ de links já decorados preservando params originais", () => {
  const originalCheckout = "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10";
  const doc = makeFakeDocument([originalCheckout]);
  const win: Record<string, unknown> = {
    location: {
      href: "https://loja.vercel.app/?utm_source=FB&utm_campaign=Camp1&fbclid=CLICK_REV",
      origin: "https://loja.vercel.app",
      protocol: "https:",
      search: "?utm_source=FB&utm_campaign=Camp1&fbclid=CLICK_REV",
    },
    crypto: { randomUUID: () => "12345678-1234-4234-8234-123456789012" },
  };
  vm.runInContext(
    UTM_SCRIPT,
    vm.createContext({
      window: win,
      document: doc,
      localStorage: makeMemoryStorage(),
      sessionStorage: makeMemoryStorage(),
      URL,
      URLSearchParams,
      console: { warn: () => {} },
    }),
  );

  // Inicialmente decorado com consentimento ativo
  const decorated = doc.anchors[0].href;
  assert.equal(decorated.includes("rrbfy_ctx="), true);
  assert.equal(decorated.includes("fbclid=CLICK_REV"), true);

  // Revoga consentimento → links já decorados são restaurados/limpos!
  const api = win.RRBFY as {
    setConsent: (g: boolean) => void;
    decorateUrl: (u: string) => string;
  };
  api.setConsent(false);
  const afterRevoke = new URL(doc.anchors[0].href);
  assert.equal(afterRevoke.searchParams.get("off"), "zda4nuci");
  assert.equal(afterRevoke.searchParams.get("checkoutMode"), "10");
  assert.equal(afterRevoke.searchParams.has("rrbfy_ctx"), false);
  assert.equal(afterRevoke.searchParams.has("fbclid"), false);
  assert.equal(afterRevoke.searchParams.has("src"), false);

  // decorateUrl também remove rrbfy_ctx e fbclid caso receba URL já decorada após revogação
  const cleanedDirect = new URL(api.decorateUrl(decorated));
  assert.equal(cleanedDirect.searchParams.get("off"), "zda4nuci");
  assert.equal(cleanedDirect.searchParams.has("rrbfy_ctx"), false);
  assert.equal(cleanedDirect.searchParams.has("fbclid"), false);
});

test("Homologação: estado compartilhado de sessão bloqueia outro pixel nas DUAS ordens de carregamento e na restauração", async () => {
  const mkEnv = (search: string, preseed?: Record<string, string>) => {
    let href = `https://loja.vercel.app/${search}`;
    let curSearch = search;
    const sessionStorage = makeMemoryStorage();
    if (preseed) {
      for (const [k, v] of Object.entries(preseed)) sessionStorage.setItem(k, v);
    }
    const fbqCalls: unknown[][] = [];
    const fetched: Array<{ body: Record<string, unknown> }> = [];
    const win: Record<string, unknown> = {
      location: {
        get href() {
          return href;
        },
        hostname: "loja.vercel.app",
        pathname: "/",
        get search() {
          return curSearch;
        },
        origin: "https://loja.vercel.app",
        protocol: "https:",
      },
      history: {
        replaceState: (_s: unknown, _t: string, nextUrl: string) => {
          href = `https://loja.vercel.app${nextUrl}`;
          curSearch = nextUrl.includes("?") ? `?${nextUrl.split("?")[1]}` : "";
        },
      },
      fbq: (...args: unknown[]) => fbqCalls.push(args),
      addEventListener: () => {},
    };
    const ctx = vm.createContext({
      window: win,
      document: makeFakeDocument(),
      sessionStorage,
      localStorage: makeMemoryStorage(),
      history: win.history,
      URL,
      URLSearchParams,
      fetch: (_u: string, init?: { body?: string }) => {
        const b = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
        fetched.push({ body: b });
        return Promise.resolve({
          json: () => Promise.resolve({ ok: true, status: "accepted", sessionPixelId: "2222222222" }),
        });
      },
      console: { warn: () => {}, info: () => {} },
    });
    return { ctx, fbqCalls, fetched, getHref: () => href };
  };

  const tsSearch = "?rrbfy_ts=rrbfy_ts_1234567890abcdef1234567890abcdef12345678&rrbfy_ts_for=cfg-target";

  // Ordem 1: Script ALVO carrega primeiro (remove params da URL) -> outro script carrega depois
  const envTargetFirst = mkEnv(tsSearch);
  vm.runInContext(makePixelScript("cfg-target", ["2222222222"]), envTargetFirst.ctx);
  assert.equal(envTargetFirst.getHref().includes("rrbfy_ts="), false);
  vm.runInContext(makePixelScript("cfg-other", ["9999999999"]), envTargetFirst.ctx);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(
    envTargetFirst.fbqCalls.some((c) => c[1] === "9999999999"),
    false,
    "Outro pixel não pode disparar mesmo após o script alvo remover rrbfy_ts da URL",
  );
  assert.equal(
    envTargetFirst.fbqCalls.some((c) => c[0] === "trackSingle" && c[1] === "2222222222" && c[2] === "PageView"),
    true,
  );

  // Ordem 2: Outro script carrega primeiro -> Script ALVO carrega depois
  const envOtherFirst = mkEnv(tsSearch);
  vm.runInContext(makePixelScript("cfg-other", ["9999999999"]), envOtherFirst.ctx);
  assert.equal(envOtherFirst.getHref().includes("rrbfy_ts="), true);
  vm.runInContext(makePixelScript("cfg-target", ["2222222222"]), envOtherFirst.ctx);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(envOtherFirst.fbqCalls.some((c) => c[1] === "9999999999"), false);
  assert.equal(
    envOtherFirst.fbqCalls.some((c) => c[0] === "trackSingle" && c[1] === "2222222222" && c[2] === "PageView"),
    true,
  );

  // Restauração da sessão (reload sem query params) - outro script antes e depois
  const exp = Date.now() + 60_000;
  const restored = mkEnv("", {
    rrbfy_test_session_owner: JSON.stringify({ configId: "cfg-target", exp }),
    "rrbfy_test_session_cfg-target": JSON.stringify({
      key: "rrbfy_ts_1234567890abcdef1234567890abcdef12345678",
      exp,
      configId: "cfg-target",
      pixelId: "2222222222",
    }),
  });
  vm.runInContext(makePixelScript("cfg-other", ["9999999999"]), restored.ctx);
  vm.runInContext(makePixelScript("cfg-target", ["2222222222"]), restored.ctx);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(restored.fbqCalls.some((c) => c[1] === "9999999999"), false);
  assert.equal(
    restored.fbqCalls.some((c) => c[0] === "trackSingle" && c[1] === "2222222222" && c[2] === "PageView"),
    true,
  );
});


test("Homologação: consentimento repetido não duplica PageView e falha do fbq não impede CAPI", async () => {
  const fetched: string[] = [];
  const win = {
    location: { href: "https://loja.vercel.app/", hostname: "loja.vercel.app", pathname: "/", search: "", origin: "https://loja.vercel.app" },
    fbq: () => { throw new Error("browser unavailable"); },
    addEventListener: () => {},
  };
  vm.runInContext(makePixelScript("cfg-release", ["1111111111"]), vm.createContext({
    window: win, document: makeFakeDocument(), sessionStorage: makeMemoryStorage(), localStorage: makeMemoryStorage(), history: { replaceState: () => {} }, URL, URLSearchParams,
    fetch: (_u: string, init?: { body?: string }) => {
      fetched.push(JSON.parse(init?.body ?? "{}").eventName);
      return Promise.resolve({ json: () => Promise.resolve({ status: "accepted" }) });
    }, console: { warn: () => {}, info: () => {} },
  }));
  const api = (win as unknown as { RRBFY: {setConsent: (value: boolean) => void} }).RRBFY;
  api.setConsent(true); api.setConsent(true); api.setConsent(true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(fetched, ["PageView"]);
});
