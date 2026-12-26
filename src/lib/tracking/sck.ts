/**
 * Helpers to read the tracking string that `utm-script.js` sends to checkouts
 * through `sck` / `xcod` (e.g. Hotmart, which does NOT return `utm_*` fields in
 * its webhooks — only `purchase.origin.sck` / `purchase.origin.xcod`).
 *
 * `utm-script.js` builds: [utm_source, utm_campaign, utm_medium, utm_content, utm_term].join("|")
 * Meta-style UTMs already contain "|" ("NomeCampanha|1234567890"), so the final
 * string can have 8 (or more) segments instead of 5. These helpers rebuild the
 * original five fields in both cases.
 */

export type ParsedTracking = {
  utmSource: string | null;
  utmCampaign: string | null;
  utmMedium: string | null;
  utmContent: string | null;
  utmTerm: string | null;
};

const EMPTY: ParsedTracking = {
  utmSource: null,
  utmCampaign: null,
  utmMedium: null,
  utmContent: null,
  utmTerm: null,
};

const TEST_TERM_RE = /rrbfy_test_([0-9a-f]{8})/i;

function clean(value: string | undefined): string | null {
  const v = (value ?? "").trim();
  return v ? v : null;
}

export function decodeTrackingValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let current = raw.trim();
  if (!current) return null;
  for (let i = 0; i < 2; i += 1) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) break;
      current = decoded;
    } catch {
      break;
    }
  }
  return current.trim() || null;
}

export function parseTrackingString(raw: string | null | undefined): ParsedTracking {
  const decoded = decodeTrackingValue(raw);
  if (!decoded) return { ...EMPTY };

  if (
    (decoded.includes("&") || /^(\?|\s)*utm_(?:source|campaign|medium|content)=/i.test(decoded)) &&
    /utm_(?:source|campaign|medium|content)=/i.test(decoded)
  ) {
    try {
      const params = new URLSearchParams(decoded.replace(/^\?+/, ""));
      const utmSource = clean(params.get("utm_source") ?? params.get("?utm_source") ?? undefined);
      const utmCampaign = clean(params.get("utm_campaign") ?? undefined);
      const utmMedium = clean(params.get("utm_medium") ?? undefined);
      const utmContent = clean(params.get("utm_content") ?? undefined);
      const utmTerm = clean(params.get("utm_term") ?? undefined);
      if (utmSource || utmCampaign || utmMedium || utmContent || utmTerm) {
        return { utmSource, utmCampaign, utmMedium, utmContent, utmTerm };
      }
    } catch {
      // Fall through to compact / pipe parsing
    }
  }

  if (!decoded.includes("|")) {
    const compactMatch = /^(?:(fb|ig|meta)[-_])?(\d{10,})$/i.exec(decoded);
    if (compactMatch) {
      return {
        utmSource: compactMatch[1] ? "FB" : null,
        utmCampaign: null,
        utmMedium: null,
        utmContent: compactMatch[2],
        utmTerm: null,
      };
    }
    return { ...EMPTY };
  }

  const parts = decoded.split("|");
  const n = parts.length;

  // Anchor-based Meta ID / Macro detection: resists "|" inside campaign/adset/ad names and omitted utm_term.
  const anchorIndices: number[] = [];
  for (let i = 1; i < n; i += 1) {
    const tok = (parts[i] ?? "").trim();
    if (/^\d{10,}$/.test(tok) || /^\{\{[^}]+\}\}$/.test(tok)) {
      anchorIndices.push(i);
    }
  }

  if (anchorIndices.length >= 3) {
    const [i1, i2, i3] = anchorIndices;
    return {
      utmSource: clean(parts[0]),
      utmCampaign: clean(parts.slice(1, i1 + 1).join("|")),
      utmMedium: clean(parts.slice(i1 + 1, i2 + 1).join("|")),
      utmContent: clean(parts.slice(i2 + 1, i3 + 1).join("|")),
      utmTerm: i3 + 1 < n ? clean(parts.slice(i3 + 1).join("|")) : null,
    };
  }

  // source | campaign(k) | medium(k) | content(k) | term  →  n = 3k + 2
  if (n >= 5 && (n - 2) % 3 === 0) {
    const k = (n - 2) / 3;
    const group = (start: number) => clean(parts.slice(start, start + k).join("|"));
    return {
      utmSource: clean(parts[0]),
      utmCampaign: group(1),
      utmMedium: group(1 + k),
      utmContent: group(1 + 2 * k),
      utmTerm: clean(parts[n - 1]),
    };
  }

  // Omitted utm_term or stripped trailing pipe: source | campaign(k) | medium(k) | content(k)  →  n = 3k + 1
  if (n >= 7 && (n - 1) % 3 === 0) {
    const k = (n - 1) / 3;
    const group = (start: number) => clean(parts.slice(start, start + k).join("|"));
    return {
      utmSource: clean(parts[0]),
      utmCampaign: group(1),
      utmMedium: group(1 + k),
      utmContent: group(1 + 2 * k),
      utmTerm: null,
    };
  }

  // Unknown layout: keep the legacy positional reading and treat the last
  // segment as utm_term when there are at least five segments.
  return {
    utmSource: clean(parts[0]),
    utmCampaign: clean(parts[1]),
    utmMedium: clean(parts[2]),
    utmContent: clean(parts[3]),
    utmTerm: n >= 5 ? clean(parts[n - 1]) : null,
  };
}

/**
 * Selects the richest valid tracking payload among candidate strings (e.g. `xcod` vs `sck`),
 * preventing a truncated `sck` from shadowing a complete `xcod`.
 */
export function pickBestTrackingString(
  ...candidates: Array<string | null | undefined>
): string | null {
  let bestCandidate: string | null = null;
  let bestScore = -1;

  for (const c of candidates) {
    const decoded = decodeTrackingValue(c);
    if (!decoded) continue;
    const parsed = parseTrackingString(decoded);
    const fields = [
      parsed.utmSource,
      parsed.utmCampaign,
      parsed.utmMedium,
      parsed.utmContent,
      parsed.utmTerm,
    ];
    const fieldCount = fields.filter(Boolean).length;
    const idCount = [parsed.utmCampaign, parsed.utmMedium, parsed.utmContent].filter(
      (val) => Boolean(val && /(?:^|\|)\d{10,}$/.test(val.trim())),
    ).length;
    const score =
      fieldCount * 10 +
      idCount * 15 +
      Math.min(decoded.length, 500) * 0.01 +
      (decoded.includes("|") ? 2 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestCandidate = decoded;
    }
  }

  return bestCandidate;
}

const CTX_TOKEN_RE = /rctx_[a-f0-9]{16,32}/i;

/** Returns the 8-char test id from any value containing `rrbfy_test_<id>`. */
export function extractTestShortId(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (!value) continue;
    const match = TEST_TERM_RE.exec(value);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/** Extracts the opaque server-side attribution context token (`rctx_<hex>`) if present. */
export function extractAttributionContextToken(
  ...values: Array<string | null | undefined>
): string | null {
  for (const value of values) {
    if (!value) continue;
    const match = CTX_TOKEN_RE.exec(value);
    if (match) return match[0].toLowerCase();
  }
  return null;
}

/** Removes any embedded `rctx_<hex>` token from a `src` string before using it as a fallback UTM. */
export function stripAttributionContextToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/~?rctx_[a-f0-9]{16,32}/gi, "")
    .replace(/^~+|~+$/g, "")
    .trim();
  return cleaned || null;
}
