import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { UTM_SCRIPT } from "@/lib/tracking/utm-script-source";
import { diagnosePage } from "@/lib/tracking/page-diagnostic";

type MockLink = {
  href: string;
  dataset: Record<string, string>;
  getAttribute: (k: string) => string | null;
  setAttribute: (k: string, v: string) => void;
};

function runUtm(input: {
  url: string;
  links?: Array<{ href: string; optIn?: boolean }>;
  storage?: Map<string, string>;
  nowMs?: number;
}) {
  const storage = input.storage ?? new Map<string, string>();
  const mockLinks: MockLink[] = (input.links ?? []).map((l) => {
    const obj: MockLink = {
      href: l.href,
      dataset: l.optIn ? { rrbfyUtm: "true" } : {},
      getAttribute(k: string) {
        if (k === "href") return obj.href;
        if (k === "data-rrbfy-utm") return l.optIn ? "true" : null;
        return null;
      },
      setAttribute(k: string, v: string) {
        if (k === "href") obj.href = v;
      },
    };
    return obj;
  });

  const parsed = new URL(input.url);
  const opened: string[] = [];
  const win: Record<string, unknown> = {
    location: {
      href: parsed.href,
      origin: parsed.origin,
      pathname: parsed.pathname,
      search: parsed.search,
      protocol: parsed.protocol,
    },
    crypto: { randomUUID: () => "11112222-3333-4444-8555-666677778888" },
    open: (url: string) => {
      opened.push(url);
      return null;
    },
  };

  const sandbox = {
    URL,
    URLSearchParams,
    Date: { now: () => input.nowMs ?? 1_750_000_000_000 },
    window: win,
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
    sessionStorage: {
      getItem: (k: string) => storage.get(`sess:${k}`) ?? null,
      setItem: (k: string, v: string) => storage.set(`sess:${k}`, v),
    },
    document: {
      readyState: "complete",
      cookie: "",
      querySelectorAll: () => mockLinks,
      addEventListener: () => {},
    },
    console: { warn: () => {}, info: () => {} },
  };

  vm.runInNewContext(UTM_SCRIPT, sandbox);
  const rrbfy = win.RRBFY as {
    decorateUrl: (u: string, opts?: { force?: boolean }) => string;
    openCheckout: (u: string, opts?: { newTab?: boolean }) => unknown;
    getAttribution: () => {
      firstTouch: Record<string, string>;
      lastTouch: Record<string, string>;
      contextToken: string | null;
    };
  };

  return { links: mockLinks, storage, opened, rrbfy, win };
}

test("1. Nova campanha substitui atomicamente lastTouch sem misturar parâmetros antigos (utm_content/utm_term/fbclid)", () => {
  const storage = new Map<string, string>();

  // Visit 1: Campaign A (complete UTMs + fbclid)
  runUtm({
    url: "https://cavandoopoco.vercel.app/?utm_source=FB&utm_campaign=CampA|111&utm_medium=SetA|222&utm_content=AdA|333&utm_term=Feed&fbclid=click_A",
    storage,
    nowMs: 1_000_000,
  });

  // Visit 2: Campaign B (partial UTMs — NO utm_content, NO utm_term, NO fbclid)
  const v2 = runUtm({
    url: "https://cavandoopoco.vercel.app/?utm_source=IG&utm_campaign=CampB|999&utm_medium=SetB|888",
    links: [{ href: "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10" }],
    storage,
    nowMs: 2_000_000,
  });

  const out = new URL(v2.links[0].href);
  assert.equal(out.searchParams.get("off"), "zda4nuci", "Parâmetro off da oferta deve ser preservado");
  assert.equal(out.searchParams.get("checkoutMode"), "10", "checkoutMode deve ser preservado");
  assert.equal(out.searchParams.get("utm_source"), "IG");
  assert.equal(out.searchParams.get("utm_campaign"), "CampB|999");
  assert.equal(out.searchParams.get("utm_medium"), "SetB|888");
  assert.equal(out.searchParams.has("utm_content"), false, "utm_content antigo da CampA NÃO pode vazar para CampB");
  assert.equal(out.searchParams.has("utm_term"), false, "utm_term antigo da CampA NÃO pode vazar para CampB");
  assert.equal(out.searchParams.has("fbclid"), false, "fbclid antigo da CampA NÃO pode vazar para CampB");
  assert.equal(out.searchParams.get("sck"), "IG|CampB|999|SetB|888||");
  assert.equal(out.searchParams.get("xcod"), "IG|CampB|999|SetB|888||");

  const attr = v2.rrbfy.getAttribution();
  assert.equal(attr.firstTouch.utm_campaign, "CampA|111", "firstTouch preserva a origem inicial");
  assert.equal(attr.lastTouch.utm_campaign, "CampB|999", "lastTouch reflete somente a campanha atual");
});

test("2. Visita direta reutiliza lastTouch válido e expira após TTL sem inventar campanha", () => {
  const storage = new Map<string, string>();
  const t0 = 1_750_000_000_000;

  runUtm({
    url: "https://cavandoopoco.vercel.app/?utm_source=FB&utm_campaign=Camp1|111",
    storage,
    nowMs: t0,
  });

  // Return 1 day later (valid)
  const validReturn = runUtm({
    url: "https://cavandoopoco.vercel.app/",
    links: [{ href: "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10" }],
    storage,
    nowMs: t0 + 24 * 60 * 60 * 1000,
  });
  assert.equal(new URL(validReturn.links[0].href).searchParams.get("utm_campaign"), "Camp1|111");

  // Return 31 days later (expired)
  const expiredReturn = runUtm({
    url: "https://cavandoopoco.vercel.app/",
    links: [{ href: "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10" }],
    storage,
    nowMs: t0 + 31 * 24 * 60 * 60 * 1000,
  });
  const expiredUrl = new URL(expiredReturn.links[0].href);
  assert.equal(expiredUrl.searchParams.has("utm_campaign"), false);
  assert.equal(expiredUrl.searchParams.has("sck"), false);
});

test("3. Allowlist bloqueia vazamento para links externos e protege cavandoopoco.vercel.app (principal + downsell JS)", () => {
  const run = runUtm({
    url: "https://cavandoopoco.vercel.app/?utm_source=FB&utm_campaign=Livro|111&utm_medium=Cj|222&utm_content=Ad|333&utm_term=Feed",
    links: [
      { href: "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10&sck=lp_claudio2_hero" },
      { href: "https://wa.me/5599984664131" },
      { href: "https://consumer.hotmart.com/" },
      { href: "https://refund.hotmart.com/" },
      { href: "termos-de-uso.html" },
      { href: "politica-de-privacidade.html" },
      { href: "https://parceiro.exemplo.com/oferta", optIn: true },
    ],
  });

  // Main Hotmart offer decorated & preserves off + checkoutMode + moves lp_claudio2_hero into src with rctx token
  const hotmartMain = new URL(run.links[0].href);
  assert.equal(hotmartMain.searchParams.get("off"), "zda4nuci");
  assert.equal(hotmartMain.searchParams.get("checkoutMode"), "10");
  assert.match(hotmartMain.searchParams.get("sck") ?? "", /^FB\|Livro\|111\|Cj\|222\|Ad\|333\|Feed$/);
  assert.equal(hotmartMain.searchParams.get("src"), "lp_claudio2_hero");
  assert.match(hotmartMain.searchParams.get("rrbfy_ctx") ?? "", /^rctx_[a-f0-9]+$/);

  // External non-checkout links MUST remain untouched
  assert.equal(run.links[1].href, "https://wa.me/5599984664131");
  assert.equal(run.links[2].href, "https://consumer.hotmart.com/");
  assert.equal(run.links[3].href, "https://refund.hotmart.com/");
  assert.equal(run.links[4].href, "termos-de-uso.html");
  assert.equal(run.links[5].href, "politica-de-privacidade.html");

  // Explicit opt-in link gets decorated
  assert.equal(new URL(run.links[6].href).searchParams.get("utm_source"), "FB");

  // Downsell JS redirect (R$ 19,90) using window.RRBFY.decorateUrl
  const downsellDecorated = new URL(
    run.rrbfy.decorateUrl("https://pay.hotmart.com/G109117554G?off=4suwwxr5&checkoutMode=10"),
  );
  assert.equal(downsellDecorated.searchParams.get("off"), "4suwwxr5");
  assert.equal(downsellDecorated.searchParams.get("checkoutMode"), "10");
  assert.equal(downsellDecorated.searchParams.get("utm_campaign"), "Livro|111");
  assert.match(downsellDecorated.searchParams.get("xcod") ?? "", /^FB\|Livro\|111/);

  // window.open for new-tab checkout is decorated automatically
  const openFn = run.win.open as (u: string) => void;
  openFn("https://pay.hotmart.com/G109117554G?off=4suwwxr5&checkoutMode=10");
  assert.equal(new URL(run.opened[0]).searchParams.get("utm_source"), "FB");
});

test("4. diagnosePage detecta redirecionamento JS do downsell sem API RRBFY em cavandoopoco.vercel.app", () => {
  const origin = "https://rrbfyutm.vercel.app";
  const pixelId = "00f1b241-9d69-41e6-9c43-aea8f3e400f8";
  const html = `
    <head>
      <script src="${origin}/api/utm-script.js" async></script>
      <script src="${origin}/api/pixel.js?id=${pixelId}" async></script>
    </head>
    <body>
      <a class="btn checkout" href="https://pay.hotmart.com/G109117554G?off=zda4nuci&amp;checkoutMode=10">Quero meu livro digital agora</a>
      <a href="https://wa.me/5599984664131">WhatsApp</a>
      <script>
        const EXIT_CHECKOUT_URL="https://pay.hotmart.com/G109117554G?off=4suwwxr5&checkoutMode=10";
        location.assign(EXIT_CHECKOUT_URL);
      </script>
    </body>
  `;
  const diag = diagnosePage({
    html,
    finalUrl:
      "https://cavandoopoco.vercel.app/?utm_source=RRBFY_DIAG&utm_campaign=DiagnosticoPagina&utm_medium=ConjuntoDiagnostico&utm_content=AnuncioDiagnostico&utm_term=TesteIsolado",
    redirects: [],
    pixel: {
      id: pixelId,
      pixel_id: "1234567890",
      status: "active",
      delivery_method: "both",
      ic_enabled: true,
      ic_rule_type: "contains_text",
      ic_button_text: "Quero meu livro digital agora",
    },
    origins: [origin],
  });

  const byId = Object.fromEntries(diag.findings.map((f) => [f.id, f]));
  assert.equal(byId.links.status, "pass");
  assert.equal(byId.sck.status, "pass");
  assert.equal(byId["external-isolation"], undefined, "Links externos não devem vazar UTMs");
  assert.equal(byId["js-redirect"]?.status, "warning");
});
