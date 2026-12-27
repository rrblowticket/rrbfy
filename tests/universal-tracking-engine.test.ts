import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {
  isOriginAuthorizedForDomains,
  parseAllowedDomains,
  sanitizeEventSourceUrl,
} from "@/lib/tracking/domains";
import {
  signInstallToken,
  signPageTestSessionToken,
  verifyInstallToken,
  verifyPageTestSessionToken,
} from "@/lib/tracking/install-signature";
import { SlidingWindowRateLimiter } from "@/lib/tracking/rate-limit";
import {
  buildUniversalPixelScript,
  dispatchUniversalWebEvent,
  memoryWebEventDedup,
  parseWebEventPayload,
  resolvePixelDestinations,
} from "@/lib/tracking/universal-pixel";
import {
  computePixelConnectionStatus,
  validatePixelPayload,
} from "@/lib/tracking/pixel-validation";

const SECRET = "test-signing-secret-with-at-least-32-chars";
const CONFIG_ID = "11111111-2222-4333-8444-555555555555";
const DASH_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const USER_ID = "99999999-8888-4777-8666-555555555555";
const PIXEL_A = "123456789012345";
const PIXEL_B = "987654321098765";

test("1. Domínios autorizados: normalização, bloqueio de sufixo enganoso e sanitização de PII", () => {
  const parsed = parseAllowedDomains("https://www.CavandoOPoco.vercel.app/, loja.exemplo.com\n*.evil.com");
  assert.deepEqual(parsed.domains, ["cavandoopoco.vercel.app", "loja.exemplo.com"]);
  assert.deepEqual(parsed.invalid, ["*.evil.com"]);

  assert.equal(isOriginAuthorizedForDomains("https://cavandoopoco.vercel.app", parsed.domains), true);
  assert.equal(isOriginAuthorizedForDomains("https://www.cavandoopoco.vercel.app/oferta", parsed.domains), true);
  assert.equal(isOriginAuthorizedForDomains("https://evil-cavandoopoco.vercel.app", parsed.domains), false);
  assert.equal(isOriginAuthorizedForDomains("https://cavandoopoco.vercel.app.attacker.com", parsed.domains), false);
  assert.equal(isOriginAuthorizedForDomains("http://cavandoopoco.vercel.app", parsed.domains), false);

  const cleanUrl = sanitizeEventSourceUrl(
    "https://cavandoopoco.vercel.app/?utm_source=FB&email=cliente@email.com&cpf=12345678900&phone=11999999999&rrbfy_test_session=secret#topo",
  );
  assert.ok(cleanUrl);
  assert.equal(cleanUrl.hash, "");
  assert.equal(cleanUrl.searchParams.get("utm_source"), "FB");
  assert.equal(cleanUrl.searchParams.has("email"), false);
  assert.equal(cleanUrl.searchParams.has("cpf"), false);
  assert.equal(cleanUrl.searchParams.has("phone"), false);
  assert.equal(cleanUrl.searchParams.has("rrbfy_test_session"), false);
});

test("2. Validação de cadastro de Pixel e 7 estados distintos sem confundir cadastrado com validado", () => {
  const invalidNoDash = validatePixelPayload(
    { name: "Meu Pixel", pixel_id: PIXEL_A },
    { isUpdate: false },
  );
  assert.equal(invalidNoDash.ok, false);

  const invalidId = validatePixelPayload(
    { name: "Meu Pixel", pixel_id: "abc-invalid", dashboard_id: DASH_ID },
    { isUpdate: false },
  );
  assert.equal(invalidId.ok, false);

  const valid = validatePixelPayload(
    {
      name: "Pixel Novo Produção",
      pixel_id: `${PIXEL_A}, ${PIXEL_B}`,
      dashboard_id: DASH_ID,
      allowed_domains: "minhapagina.vercel.app",
      delivery_method: "both",
      access_token: "EAAG_synthetic_token",
      lead_enabled: true,
      lead_rule_type: "form_submit",
      atc_enabled: true,
      atc_rule_type: "css_selector",
      atc_rule_value: ".add-cart",
    },
    { isUpdate: false },
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(valid.value.pixelIds, [PIXEL_A, PIXEL_B]);
    assert.deepEqual(valid.value.allowedDomains, ["minhapagina.vercel.app"]);
  }

  assert.equal(computePixelConnectionStatus({ status: "inactive", deliveryMethod: "both", hasToken: true, allowedDomains: ["a.com"] }), "inactive");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "both", hasToken: true, allowedDomains: [] }), "incomplete");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "server", hasToken: false, allowedDomains: ["a.com"] }), "incomplete");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "both", hasToken: true, allowedDomains: ["a.com"], tokenCheck: "auth_rejected" }), "invalid_token");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "both", hasToken: true, allowedDomains: ["a.com"], tokenCheck: "not_checked" }), "pending");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "both", hasToken: true, allowedDomains: ["a.com"], tokenCheck: "ok" }), "registered");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "both", hasToken: true, allowedDomains: ["a.com"], tokenCheck: "ok", scriptDetected: true }), "script_installed");
  assert.equal(computePixelConnectionStatus({ status: "active", deliveryMethod: "both", hasToken: true, allowedDomains: ["a.com"], tokenCheck: "ok", hasValidatedEvent: true }), "validated");
});

test("3. Tokens HMAC de instalação e sessões temporárias de teste CAPI", () => {
  const nowSec = 1_700_000_000;
  const tok = signInstallToken(
    { configId: CONFIG_ID, allowedDomains: ["loja.exemplo.com"], issuedAtSec: nowSec },
    SECRET,
  );
  assert.equal(verifyInstallToken(tok, { configId: CONFIG_ID, allowedDomains: ["loja.exemplo.com"], nowSec: nowSec + 10 }, SECRET), true);
  assert.equal(verifyInstallToken(tok, { configId: "other-config", allowedDomains: ["loja.exemplo.com"], nowSec: nowSec + 10 }, SECRET), false);
  assert.equal(verifyInstallToken(tok, { configId: CONFIG_ID, allowedDomains: ["other.com"], nowSec: nowSec + 10 }, SECRET), false);
  assert.equal(verifyInstallToken(tok, { configId: CONFIG_ID, allowedDomains: ["loja.exemplo.com"], nowSec: nowSec + 20000 }, SECRET), false);

  const sTok = signPageTestSessionToken(
    {
      sessionId: "sess-1",
      configId: CONFIG_ID,
      dashboardId: DASH_ID,
      userId: USER_ID,
      pixelId: PIXEL_A,
      testEventCode: "TEST3223",
      targetOrigin: "https://loja.exemplo.com",
      nowSec,
      ttlSec: 900,
    },
    SECRET,
  );
  const claims = verifyPageTestSessionToken(sTok, { configId: CONFIG_ID, origin: "https://loja.exemplo.com", nowSec: nowSec + 30 }, SECRET);
  assert.ok(claims);
  assert.equal(claims.testEventCode, "TEST3223");
  assert.equal(verifyPageTestSessionToken(sTok, { configId: CONFIG_ID, origin: "https://evil.com", nowSec: nowSec + 30 }, SECRET), null);
  assert.equal(verifyPageTestSessionToken(sTok, { configId: CONFIG_ID, origin: "https://loja.exemplo.com", nowSec: nowSec + 1200 }, SECRET), null);
});

type SimClickEvent = {
  isTrusted: boolean;
  target: {
    closest: (sel: string) => Record<string, unknown> | null;
  };
};

function createBrowserSandbox(options: {
  mode: "browser" | "server" | "both";
  pixelIds?: string[];
  url?: string;
  cookie?: string;
  leadEnabled?: boolean;
  atcEnabled?: boolean;
  atcRuleValue?: string;
}) {
  const calls: unknown[][] = [];
  const posts: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];
  const clickListeners: Array<(e: SimClickEvent) => void> = [];
  const submitListeners: Array<(e: Record<string, unknown>) => void> = [];
  const popListeners: Array<() => void> = [];
  const storage = new Map<string, string>();
  let seq = 0;

  const locUrl = new URL(options.url ?? "https://novapagina.vercel.app/?fbclid=IwAR_real_click_12345");
  const location = {
    href: locUrl.href,
    origin: locUrl.origin,
    pathname: locUrl.pathname,
    search: locUrl.search,
  };

  const history = {
    state: null as unknown,
    pushState(state: unknown, _title: string, next?: string) {
      this.state = state;
      if (next) {
        const u = new URL(next, location.origin);
        location.href = u.href;
        location.pathname = u.pathname;
        location.search = u.search;
      }
    },
    replaceState(state: unknown, _title: string, next?: string) {
      this.pushState(state, _title, next);
    },
  };

  const win: Record<string, unknown> = {
    location,
    crypto: { randomUUID: () => `12345678-1234-4abc-8abc-1234567890${String(++seq).padStart(2, "0")}` },
    fbq: (...args: unknown[]) => calls.push(args),
    addEventListener: (ev: string, fn: () => void) => {
      if (ev === "popstate") popListeners.push(fn);
    },
  };

  const sandbox = {
    window: win,
    location,
    history,
    URL,
    URLSearchParams,
    console: {
      warn: (...args: unknown[]) => warnings.push(args.join(" ")),
      info: () => {},
    },
    sessionStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
    document: {
      cookie: options.cookie ?? "_fbp=fb.1.1700000000000.1234567890",
      addEventListener: (name: string, fn: unknown) => {
        if (name === "click") clickListeners.push(fn as (e: SimClickEvent) => void);
        if (name === "submit") submitListeners.push(fn as (e: Record<string, unknown>) => void);
      },
    },
    setTimeout: (fn: () => void) => fn(),
    fetch: async (_url: string, init: RequestInit) => {
      posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return { json: async () => ({ status: "accepted" }) };
    },
  };

  const script = buildUniversalPixelScript({
    configId: CONFIG_ID,
    pixelIds: options.pixelIds ?? [PIXEL_A, PIXEL_B],
    mode: options.mode,
    endpoint: `https://rrbfyutm.vercel.app/api/pixel.js?id=${CONFIG_ID}`,
    installToken: "signed-install-token",
    capiEnabled: true,
    icEnabled: true,
    icRuleType: "contains_text",
    icTexts: ["quero meu livro"],
    leadEnabled: Boolean(options.leadEnabled),
    leadRuleType: "form_submit",
    leadRuleValue: "",
    atcEnabled: Boolean(options.atcEnabled),
    atcRuleType: "css_selector",
    atcRuleValue: options.atcRuleValue ?? ".add-to-cart",
  });

  vm.runInNewContext(script, sandbox);

  const click = (el: Record<string, unknown>, isTrusted = true) => {
    const ev: SimClickEvent = {
      isTrusted,
      target: {
        closest: (sel: string) => {
          if (sel === "a[href]" && typeof el.href === "string") return el;
          return el;
        },
      },
    };
    clickListeners.forEach((fn) => fn(ev));
  };

  const submitForm = (form: Record<string, unknown>, isTrusted = true) => {
    submitListeners.forEach((fn) => fn({ isTrusted, target: form }));
  };

  return {
    win,
    calls,
    posts,
    warnings,
    history,
    click,
    submitForm,
    rerun: () => vm.runInNewContext(script, sandbox),
  };
}

test("4. Modo both usa trackSingle por pixel, mesmo event_id, bloqueia duplicação e ignora pushState na mesma URL", () => {
  const b = createBrowserSandbox({ mode: "both", leadEnabled: true, atcEnabled: true });

  // Rerun duplicate script tag -> ignored
  b.rerun();
  assert.ok(b.warnings.some((w) => w.includes("duplicate_script_ignored")));

  const pvTracks = b.calls.filter((c) => c[0] === "trackSingle" && c[2] === "PageView");
  assert.equal(pvTracks.length, 2, "Deve disparar trackSingle separadamente para os 2 pixels");
  assert.equal(pvTracks[0][1], PIXEL_A);
  assert.equal(pvTracks[1][1], PIXEL_B);

  const pvServer = b.posts.filter((p) => p.eventName === "PageView");
  assert.equal(pvServer.length, 1);
  assert.equal((pvTracks[0][4] as { eventID: string }).eventID, pvServer[0].eventId);
  assert.equal((pvTracks[1][4] as { eventID: string }).eventID, pvServer[0].eventId);
  assert.equal(pvServer[0].fbp, "fb.1.1700000000000.1234567890");
  assert.match(String(pvServer[0].fbc), /^fb\.1\.\d+\.IwAR_real_click_12345$/);

  // Mobile back-guard pushState keeping same pathname+search must NOT fire another PageView
  b.history.pushState({ cavandoExitGuard: true }, "", (b.win.location as { href: string }).href);
  assert.equal(b.posts.filter((p) => p.eventName === "PageView").length, 1);

  // Real SPA route navigation MUST fire a new PageView
  b.history.pushState({}, "", "/etapa-2?fbclid=IwAR_real_click_12345");
  assert.equal(b.posts.filter((p) => p.eventName === "PageView").length, 2);

  // Generic click must NOT fire Lead, AddToCart, InitiateCheckout or Purchase
  b.click({ innerText: "Ler mais sobre a autora", classList: { contains: () => false }, matches: () => false, getAttribute: () => null });
  assert.equal(b.posts.filter((p) => p.eventName !== "PageView").length, 0);

  // Real checkout click fires InitiateCheckout once even on rapid double-click
  const checkoutBtn = {
    href: "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10",
    innerText: "Quero meu livro digital agora",
    classList: { contains: (c: string) => c === "checkout" },
    matches: () => false,
    getAttribute: (k: string) => (k === "href" ? "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10" : null),
  };
  b.click(checkoutBtn);
  b.click(checkoutBtn); // cooldown blocks duplicate
  assert.equal(b.posts.filter((p) => p.eventName === "InitiateCheckout").length, 1);

  // Real Lead form submit fires Lead
  b.submitForm({
    id: "form-ebook",
    getAttribute: () => "/captura",
    querySelector: () => ({ type: "email" }),
  });
  assert.equal(b.posts.filter((p) => p.eventName === "Lead").length, 1);

  // Real AddToCart button fires AddToCart
  b.click({
    innerText: "Adicionar",
    classList: { contains: () => false },
    matches: (sel: string) => sel === ".add-to-cart",
    getAttribute: () => null,
  });
  assert.equal(b.posts.filter((p) => p.eventName === "AddToCart").length, 1);

  // Purchase MUST be blocked in the browser
  const api = b.win.RRBFY as { track: (e: string) => unknown };
  assert.equal(api.track("Purchase"), null);
  assert.ok(b.warnings.some((w) => w.includes("purchase_blocked_on_browser")));
});

test("5. Modo server-only gera coletor JS funcional (nunca vazio) e modo browser-only não envia CAPI", () => {
  const srv = createBrowserSandbox({ mode: "server", pixelIds: [PIXEL_A] });
  assert.equal(srv.calls.length, 0, "Server-only não deve chamar fbq no navegador");
  assert.equal(srv.posts.length, 1, "Server-only deve enviar PageView ao endpoint RRBFY");
  assert.equal(srv.posts[0].eventName, "PageView");

  const brw = createBrowserSandbox({ mode: "browser", pixelIds: [PIXEL_A] });
  assert.equal(brw.posts.length, 0, "Browser-only não deve enviar CAPI");
  assert.equal(brw.calls.filter((c) => c[0] === "trackSingle" && c[2] === "PageView").length, 1);
});

test("6. Segurança CAPI: bloqueio de Purchase, payload inválido, rate limit, credenciais por pixel e dedup", async () => {
  assert.equal(
    parseWebEventPayload({
      eventName: "Purchase",
      eventId: "rrbfy_web_12345678-1234-4abc-8abc-123456789012",
      sourceUrl: "https://loja.exemplo.com/",
    }),
    null,
  );

  const limiter = new SlidingWindowRateLimiter();
  for (let i = 0; i < 3; i++) {
    assert.equal(limiter.check("k", 3, 10_000, 1000).allowed, true);
  }
  assert.equal(limiter.check("k", 3, 10_000, 1000).allowed, false);

  const dests = resolvePixelDestinations({
    pixel_id: `${PIXEL_A}, ${PIXEL_B}`,
    access_token: null,
    pixel_credentials: [{ pixel_id: PIXEL_A, access_token: "tok-A" }],
  });
  assert.equal(dests[0].credentialSource, "per_pixel");
  assert.equal(dests[1].credentialSource, "missing");

  memoryWebEventDedup.clear();
  let calls = 0;
  const transport: typeof fetch = async (_url, init) => {
    calls++;
    const body = JSON.parse(String(init?.body)) as { data: Array<{ event_source_url: string }>; test_event_code?: string };
    assert.equal(body.test_event_code, undefined, "Tráfego real não deve enviar test_event_code");
    assert.equal(body.data[0].event_source_url.includes("email="), false);
    return Response.json({ events_received: 1, fbtrace_id: "TRACE1" });
  };

  const first = await dispatchUniversalWebEvent({
    configId: CONFIG_ID,
    eventName: "PageView",
    eventId: "rrbfy_web_12345678-1234-4abc-8abc-123456789099",
    sourceUrl: "https://loja.exemplo.com/?email=secret@example.com&utm_source=FB",
    userAgent: "TestAgent/1.0",
    clientIp: "203.0.113.10",
    fbp: "fb.1.1700000000.99999",
    fbc: "fb.1.1700000000.clickid",
    destinations: dests,
    transport,
  });
  assert.equal(first[0].status, "accepted");
  assert.equal(first[1].status, "missing_credential");
  assert.equal(calls, 1);

  const second = await dispatchUniversalWebEvent({
    configId: CONFIG_ID,
    eventName: "PageView",
    eventId: "rrbfy_web_12345678-1234-4abc-8abc-123456789099",
    sourceUrl: "https://loja.exemplo.com/?utm_source=FB",
    userAgent: "TestAgent/1.0",
    clientIp: "203.0.113.10",
    destinations: [dests[0]],
    transport,
  });
  assert.equal(second[0].status, "duplicate");
  assert.equal(calls, 1, "Evento duplicado não deve reenviar à Meta");
});
