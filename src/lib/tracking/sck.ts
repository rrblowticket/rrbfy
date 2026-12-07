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

export function parseTrackingString(raw: string | null | undefined): ParsedTracking {
  if (!raw || !raw.includes("|")) return { ...EMPTY };
  const parts = raw.split("|");
  const n = parts.length;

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

/** Returns the 8-char test id from any value containing `rrbfy_test_<id>`. */
export function extractTestShortId(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (!value) continue;
    const match = TEST_TERM_RE.exec(value);
    if (match) return match[1].toLowerCase();
  }
  return null;
}
