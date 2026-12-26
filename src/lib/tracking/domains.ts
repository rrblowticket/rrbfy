import { isIP } from "node:net";

const SENSITIVE_QUERY_KEYS = new Set([
  "email",
  "e-mail",
  "mail",
  "phone",
  "telefone",
  "tel",
  "celular",
  "whatsapp",
  "cpf",
  "cnpj",
  "doc",
  "documento",
  "name",
  "nome",
  "full_name",
  "fullname",
  "token",
  "access_token",
  "password",
  "senha",
  "hottok",
  "secret",
  "rrbfy_test_session",
]);

const HOSTNAME_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i;

function stripWww(host: string): string {
  return host.replace(/^www\./i, "");
}

/**
 * Normalizes a single domain entry from user input (accepts bare hostname or full URL).
 * Rejects wildcards, credentials, non-http(s) schemes and private/raw IPs (except explicit localhost).
 */
export function normalizeDomainEntry(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.includes("*") || trimmed.includes("@")) return null;

  let candidate: URL;
  try {
    candidate = /^https?:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : new URL(`https://${trimmed}`);
  } catch {
    return null;
  }

  if (candidate.protocol !== "https:" && candidate.protocol !== "http:") {
    return null;
  }
  if (candidate.username || candidate.password) return null;

  const host = candidate.hostname.toLowerCase();
  if (host === "localhost") {
    return candidate.port ? `localhost:${candidate.port}` : "localhost";
  }

  if (isIP(host.replace(/^\[|\]$/g, ""))) return null;
  if (candidate.port) return null;
  if (!HOSTNAME_RE.test(host)) return null;
  if (/\.(?:local|localhost|internal|lan|home|onion)$/i.test(host)) {
    return null;
  }

  return stripWww(host);
}

/**
 * Parses allowed domains from string array, comma/newline-separated string, or null/undefined.
 */
export function parseAllowedDomains(input: unknown): {
  domains: string[];
  invalid: string[];
} {
  const rawList: string[] = Array.isArray(input)
    ? input.map((v) => String(v ?? ""))
    : typeof input === "string"
      ? input.split(/[\s,;\n]+/)
      : [];

  const domainsSet = new Set<string>();
  const invalid: string[] = [];

  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const norm = normalizeDomainEntry(trimmed);
    if (!norm) {
      invalid.push(trimmed);
    } else {
      domainsSet.add(norm);
    }
  }

  return {
    domains: Array.from(domainsSet),
    invalid,
  };
}

/**
 * Checks whether an HTTP Origin or full page URL matches the configured allowed domains.
 * Enforces exact hostname equality (allowing only optional `www.` prefix equivalence).
 * Never allows deceptive suffix matches like `evil-example.com` for `example.com`.
 */
export function isOriginAuthorizedForDomains(
  originOrUrl: string,
  allowedDomains: string[],
): boolean {
  if (!originOrUrl || !allowedDomains.length) return false;
  let parsed: URL;
  try {
    parsed = new URL(originOrUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase();
  const isLocal = host === "localhost";
  if (isLocal) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const withPort = parsed.port ? `localhost:${parsed.port}` : "localhost";
    return allowedDomains.some((raw) => {
      const d = normalizeDomainEntry(raw);
      return d === withPort || d === "localhost";
    });
  }

  if (parsed.protocol !== "https:") return false;
  if (parsed.port) return false;
  const normalizedHost = stripWww(host);
  return allowedDomains.some((raw) => {
    const d = normalizeDomainEntry(raw);
    return Boolean(d && d !== "localhost" && d === normalizedHost);
  });
}

/**
 * Validates and sanitizes an `event_source_url` before sending to Meta CAPI or
 * persisting in server-side attribution context. Removes hash fragments and any
 * known sensitive query parameters (PII / credentials / test session tokens).
 */
export function sanitizeEventSourceUrl(rawUrl: string): URL | null {
  if (!rawUrl || rawUrl.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const isLocal = url.hostname.toLowerCase() === "localhost";
  if (isLocal) {
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  } else if (url.protocol !== "https:") {
    return null;
  }
  if (url.username || url.password) return null;
  url.hash = "";

  for (const key of Array.from(url.searchParams.keys())) {
    const lk = key.toLowerCase();
    if (SENSITIVE_QUERY_KEYS.has(lk) || /pass|secret|token|email|cpf|cnpj|phone|celular/.test(lk)) {
      url.searchParams.delete(key);
    }
  }
  return url;
}

export function extractDomainFromUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export const SUPPORTED_CHECKOUT_HOSTS = [
  "pay.hotmart.com",
  "go.hotmart.com",
  "payment.hotmart.com",
  "pay.kiwify.com.br",
  "kiwify.app",
  "pay.cakto.com.br",
  "checkout.cakto.com.br",
  "pay.kirvano.com",
  "mercadopago.com.br",
  "www.mercadopago.com.br",
  "mpago.la",
  "sun.eduzz.com",
  "chk.eduzz.com",
  "app.monetizze.com.br",
  "ev.braip.com",
  "pay.greenn.com.br",
  "payfast.greenn.com.br",
  "lastlink.com",
] as const;

export function isAuthorizedCheckoutUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  if (
    SUPPORTED_CHECKOUT_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
  ) {
    return true;
  }
  if (
    (host === "hotmart.com" || host === "www.hotmart.com") &&
    url.pathname.startsWith("/product")
  ) {
    return true;
  }
  return false;
}
