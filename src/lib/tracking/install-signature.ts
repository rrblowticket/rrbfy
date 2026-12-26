import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type InstallTokenClaims = {
  configId: string;
  domainsHash: string;
  iat: number;
};

export type PageTestSessionClaims = {
  sessionId: string;
  configId: string;
  dashboardId: string;
  userId: string;
  pixelId: string;
  testEventCode: string;
  targetOrigin: string;
  exp: number;
};

const INSTALL_DEFAULT_MAX_AGE_SEC = 14400; // 4 hours
const TEST_CODE_RE = /^TEST[A-Z0-9]{1,64}$/i;

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string | null {
  try {
    return Buffer.from(input, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

function computeSig(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function safeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Resolves the server-only HMAC signing secret.
 * Never falls back to a public hardcoded string in production.
 */
export function getTrackingSigningSecret(): string | null {
  const raw =
    process.env.RRBFY_TRACKING_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  return raw.length >= 16 ? raw : null;
}

export function hashAllowedDomains(domains: string[]): string {
  const canonical = Array.from(new Set(domains.map((d) => d.trim().toLowerCase())))
    .sort()
    .join(",");
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export function signInstallToken(
  input: { configId: string; allowedDomains: string[]; issuedAtSec?: number },
  secret: string,
): string {
  const claims: InstallTokenClaims = {
    configId: input.configId,
    domainsHash: hashAllowedDomains(input.allowedDomains),
    iat: input.issuedAtSec ?? Math.floor(Date.now() / 1000),
  };
  const encoded = base64UrlEncode(JSON.stringify(claims));
  const sig = computeSig(`inst.${encoded}`, secret);
  return `${encoded}.${sig}`;
}

export function verifyInstallToken(
  token: string,
  expected: {
    configId: string;
    allowedDomains: string[];
    nowSec?: number;
    maxAgeSec?: number;
  },
  secret: string,
): boolean {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return false;

  const expectedSig = computeSig(`inst.${encoded}`, secret);
  if (!safeEqualStr(sig, expectedSig)) return false;

  const decoded = base64UrlDecode(encoded);
  if (!decoded) return false;

  let claims: Partial<InstallTokenClaims>;
  try {
    claims = JSON.parse(decoded) as Partial<InstallTokenClaims>;
  } catch {
    return false;
  }

  if (
    typeof claims.configId !== "string" ||
    typeof claims.domainsHash !== "string" ||
    typeof claims.iat !== "number" ||
    !Number.isFinite(claims.iat)
  ) {
    return false;
  }

  const nowSec = expected.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAgeSec = expected.maxAgeSec ?? INSTALL_DEFAULT_MAX_AGE_SEC;
  if (claims.configId !== expected.configId) return false;
  if (claims.domainsHash !== hashAllowedDomains(expected.allowedDomains)) {
    return false;
  }
  if (claims.iat > nowSec + 60) return false;
  if (nowSec - claims.iat > maxAgeSec) return false;

  return true;
}

export function signPageTestSessionToken(
  claims: Omit<PageTestSessionClaims, "exp"> & { ttlSec?: number; nowSec?: number },
  secret: string,
): string {
  const nowSec = claims.nowSec ?? Math.floor(Date.now() / 1000);
  const ttlSec = Math.min(Math.max(claims.ttlSec ?? 900, 60), 3600);
  const payload: PageTestSessionClaims = {
    sessionId: claims.sessionId,
    configId: claims.configId,
    dashboardId: claims.dashboardId,
    userId: claims.userId,
    pixelId: claims.pixelId,
    testEventCode: claims.testEventCode.trim(),
    targetOrigin: claims.targetOrigin,
    exp: nowSec + ttlSec,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = computeSig(`ptest.${encoded}`, secret);
  return `${encoded}.${sig}`;
}

export function verifyPageTestSessionToken(
  token: string,
  expected: {
    configId: string;
    origin?: string | null;
    nowSec?: number;
  },
  secret: string,
): PageTestSessionClaims | null {
  if (!token || !secret || token.length > 1500) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = computeSig(`ptest.${encoded}`, secret);
  if (!safeEqualStr(sig, expectedSig)) return null;

  const decoded = base64UrlDecode(encoded);
  if (!decoded) return null;

  let claims: Partial<PageTestSessionClaims>;
  try {
    claims = JSON.parse(decoded) as Partial<PageTestSessionClaims>;
  } catch {
    return null;
  }

  if (
    typeof claims.sessionId !== "string" ||
    typeof claims.configId !== "string" ||
    typeof claims.dashboardId !== "string" ||
    typeof claims.userId !== "string" ||
    typeof claims.pixelId !== "string" ||
    typeof claims.testEventCode !== "string" ||
    typeof claims.targetOrigin !== "string" ||
    typeof claims.exp !== "number"
  ) {
    return null;
  }

  if (!TEST_CODE_RE.test(claims.testEventCode)) return null;
  const nowSec = expected.nowSec ?? Math.floor(Date.now() / 1000);
  if (claims.exp < nowSec) return null;
  if (claims.configId !== expected.configId) return null;
  if (expected.origin && claims.targetOrigin !== expected.origin) return null;

  return claims as PageTestSessionClaims;
}
