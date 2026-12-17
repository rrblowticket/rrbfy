import {
  extractTestShortId,
  parseTrackingString,
  pickBestTrackingString,
} from "@/lib/tracking/sck";
import { rootCheckoutKey } from "@/lib/webhooks/normalize";
import type {
  ConsolidatedCheckout,
  DataAvailabilityState,
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  ReconciledOrder,
} from "./types";

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundDecimal(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Exact ratio without returning 0, NaN, or Infinity when denominator <= 0
 * or inputs are missing. Returns null when undefined mathematically.
 */
export function safeRatio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
  multiplier = 1,
): number | null {
  if (
    numerator === null ||
    numerator === undefined ||
    denominator === null ||
    denominator === undefined
  ) {
    return null;
  }
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  const res = (numerator / denominator) * multiplier;
  return Number.isFinite(res) ? res : null;
}

/**
 * 95% Wilson score confidence interval (returned as percentage [0..100]).
 * Protects small samples from overconfident conclusions.
 */
export function wilsonInterval95(
  successes: number,
  trials: number,
): [number, number] | null {
  if (!Number.isFinite(trials) || trials <= 0 || !Number.isFinite(successes)) {
    return null;
  }
  const n = trials;
  const k = Math.max(0, Math.min(n, successes));
  const p = k / n;
  const z = 1.959963984540054;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const rad = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
  const low = Math.max(0, (center - rad) / denom) * 100;
  const high = Math.min(1, (center + rad) / denom) * 100;
  return [roundDecimal(low, 2), roundDecimal(high, 2)];
}

export function safeDecodeUriValue(raw: string | null | undefined): string | null {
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

export function splitMetaPart(raw: string | null | undefined): {
  raw: string | null;
  name: string | null;
  id: string | null;
} {
  const decoded = safeDecodeUriValue(raw);
  if (!decoded) return { raw: null, name: null, id: null };

  const pipeIdx = decoded.lastIndexOf("|");
  if (pipeIdx !== -1) {
    const left = decoded.slice(0, pipeIdx).trim();
    const right = decoded.slice(pipeIdx + 1).trim();
    if (/^\d{6,}$/.test(right)) {
      return {
        raw: decoded,
        name: left || null,
        id: right,
      };
    }
  }
  if (/^\d{6,}$/.test(decoded)) {
    return { raw: decoded, name: null, id: decoded };
  }
  return { raw: decoded, name: decoded, id: null };
}

export type DecodedUtms = {
  utmSource: string | null;
  utmCampaign: string | null;
  utmMedium: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  campaign: { raw: string | null; name: string | null; id: string | null };
  adset: { raw: string | null; name: string | null; id: string | null };
  ad: { raw: string | null; name: string | null; id: string | null };
  testShortId: string | null;
  hasAnyTracking: boolean;
};

function preferRicherUtm(directVal: string | null, pipeVal: string | null): string | null {
  if (!directVal) return pipeVal;
  if (!pipeVal) return directVal;
  if (!splitMetaPart(directVal).id && splitMetaPart(pipeVal).id) return pipeVal;
  return directVal;
}

export function decodeAndParseUtms(input: {
  utmSource?: string | null;
  utmCampaign?: string | null;
  utmMedium?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  sck?: string | null;
  xcod?: string | null;
}): DecodedUtms {
  const decodedSck = safeDecodeUriValue(input.sck);
  const decodedXcod = safeDecodeUriValue(input.xcod);
  const bestTracking = pickBestTrackingString(decodedXcod, decodedSck);
  const parsedFromPipe = parseTrackingString(bestTracking);

  const utmSource =
    safeDecodeUriValue(input.utmSource) ?? safeDecodeUriValue(parsedFromPipe.utmSource);
  const utmCampaign = preferRicherUtm(
    safeDecodeUriValue(input.utmCampaign),
    safeDecodeUriValue(parsedFromPipe.utmCampaign),
  );
  const utmMedium = preferRicherUtm(
    safeDecodeUriValue(input.utmMedium),
    safeDecodeUriValue(parsedFromPipe.utmMedium),
  );
  const utmContent = preferRicherUtm(
    safeDecodeUriValue(input.utmContent),
    safeDecodeUriValue(parsedFromPipe.utmContent),
  );
  const utmTerm =
    safeDecodeUriValue(input.utmTerm) ?? safeDecodeUriValue(parsedFromPipe.utmTerm);

  const campaign = splitMetaPart(utmCampaign);
  const adset = splitMetaPart(utmMedium);
  const ad = splitMetaPart(utmContent);
  const testShortId = extractTestShortId(utmTerm, decodedSck, decodedXcod);

  const hasAnyTracking = Boolean(
    utmCampaign ||
      utmMedium ||
      utmContent ||
      utmTerm ||
      decodedSck ||
      decodedXcod ||
      (utmSource && utmSource.toLowerCase() !== "direct"),
  );

  return {
    utmSource,
    utmCampaign,
    utmMedium,
    utmContent,
    utmTerm,
    campaign,
    adset,
    ad,
    testShortId,
    hasAnyTracking,
  };
}

export function normalizeNameKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  return normalized || null;
}

export function inferStatusPriority(status: string): number {
  const s = status.toLowerCase();
  if (s === "chargeback" || s === "refunded") return 4;
  if (s === "approved") return 3;
  if (s === "pending") return 2;
  return 1;
}

export function computeOrderNetRealized(order: DiagnosticRawOrder): {
  netRealized: number;
  isCountedApproved: boolean;
  isPendingPayment: boolean;
  isRefundedOrChargeback: boolean;
} {
  const s = (order.status ?? "").toLowerCase();
  const gross = Number(order.grossAmount ?? 0);
  const net = Number(order.netAmount ?? 0);
  const refunded = Math.max(0, Number(order.refundedAmount ?? 0));

  if (s === "pending") {
    return {
      netRealized: 0,
      isCountedApproved: false,
      isPendingPayment: true,
      isRefundedOrChargeback: false,
    };
  }

  if (s === "refunded" || s === "chargeback") {
    if (refunded > 0 && gross > 0 && refunded < gross && net > 0) {
      const ratioKept = Math.max(0, (gross - refunded) / gross);
      const netKept = roundMoney(net * ratioKept);
      return {
        netRealized: netKept,
        isCountedApproved: false,
        isPendingPayment: false,
        isRefundedOrChargeback: true,
      };
    }
    return {
      netRealized: 0,
      isCountedApproved: false,
      isPendingPayment: false,
      isRefundedOrChargeback: true,
    };
  }

  if (s === "approved") {
    if (refunded > 0 && gross > 0) {
      if (refunded >= gross) {
        return {
          netRealized: 0,
          isCountedApproved: false,
          isPendingPayment: false,
          isRefundedOrChargeback: true,
        };
      }
      const ratioKept = Math.max(0, (gross - refunded) / gross);
      return {
        netRealized: roundMoney(net * ratioKept),
        isCountedApproved: true,
        isPendingPayment: false,
        isRefundedOrChargeback: false,
      };
    }
    return {
      netRealized: roundMoney(net),
      isCountedApproved: true,
      isPendingPayment: false,
      isRefundedOrChargeback: false,
    };
  }

  return {
    netRealized: 0,
    isCountedApproved: false,
    isPendingPayment: false,
    isRefundedOrChargeback: false,
  };
}

/**
 * Deduplicates webhook + REST API backfill orders by platform + externalOrderId
 * and normalizes status, realized net amounts, and decoded UTMs.
 */
export function reconcileOrders(orders: DiagnosticRawOrder[]): ReconciledOrder[] {
  const byKey = new Map<string, DiagnosticRawOrder>();

  for (const row of orders) {
    const ext = (row.externalOrderId ?? row.id ?? "").trim().toUpperCase();
    const plat = (row.platform ?? "unknown").trim().toLowerCase();
    const dedupKey = `${plat}:${ext}`;
    const existing = byKey.get(dedupKey);
    if (!existing) {
      byKey.set(dedupKey, row);
      continue;
    }

    const curPri = inferStatusPriority(existing.status);
    const nextPri = inferStatusPriority(row.status);
    const merged: DiagnosticRawOrder = {
      ...existing,
      id: existing.id || row.id,
      status: nextPri >= curPri ? row.status : existing.status,
      grossAmount: Math.max(Number(existing.grossAmount || 0), Number(row.grossAmount || 0)),
      netAmount: Number(existing.netAmount || 0) > 0 ? existing.netAmount : row.netAmount,
      refundedAmount: Math.max(
        Number(existing.refundedAmount ?? 0),
        Number(row.refundedAmount ?? 0),
      ),
      itemRole:
        existing.itemRole && existing.itemRole !== "unknown"
          ? existing.itemRole
          : (row.itemRole ?? "unknown"),
      utmSource: existing.utmSource || row.utmSource || null,
      utmCampaign: existing.utmCampaign || row.utmCampaign || null,
      utmMedium: existing.utmMedium || row.utmMedium || null,
      utmContent: existing.utmContent || row.utmContent || null,
      utmTerm: existing.utmTerm || row.utmTerm || null,
      sck: existing.sck || row.sck || null,
      xcod: existing.xcod || row.xcod || null,
      externalProductId: existing.externalProductId || row.externalProductId || null,
      offerCode: existing.offerCode || row.offerCode || null,
      paymentMethod: existing.paymentMethod || row.paymentMethod || null,
      createdAt:
        existing.createdAt <= row.createdAt ? existing.createdAt : row.createdAt,
      approvedAt: existing.approvedAt || row.approvedAt || null,
      chargebackAt: existing.chargebackAt || row.chargebackAt || null,
    };
    byKey.set(dedupKey, merged);
  }

  const out: ReconciledOrder[] = [];
  for (const [dedupKey, order] of byKey.entries()) {
    const decoded = decodeAndParseUtms(order);
    const realized = computeOrderNetRealized(order);
    const checkoutRootKey = rootCheckoutKey(order.platform, order.externalOrderId || order.id);

    out.push({
      ...order,
      dedupKey,
      checkoutRootKey,
      parsedCampaignName: decoded.campaign.name,
      parsedCampaignId: decoded.campaign.id,
      parsedAdsetName: decoded.adset.name,
      parsedAdsetId: decoded.adset.id,
      parsedAdName: decoded.ad.name,
      parsedAdId: decoded.ad.id,
      parsedSource: decoded.utmSource,
      parsedTerm: decoded.utmTerm,
      netRealized: realized.netRealized,
      isCountedApproved: realized.isCountedApproved,
      isPendingPayment: realized.isPendingPayment,
      isRefundedOrChargeback: realized.isRefundedOrChargeback,
      hasAnyUtmOrTracking: decoded.hasAnyTracking,
    });
  }

  return out;
}

function saoPauloDateKey(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(iso) && !iso.includes("T")) {
    return iso.slice(0, 10);
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = new Date(`${earlierIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Consolidates main + bump/upsell items sharing the same root checkout key
 * and matches them to Meta entities inside the configured attribution window.
 */
export function consolidateAndMatchCheckouts(
  reconciledOrders: ReconciledOrder[],
  metaRows: DiagnosticRawMetaRow[],
  attributionWindowDays = 7,
): ConsolidatedCheckout[] {
  const byCheckout = new Map<string, ReconciledOrder[]>();
  for (const ord of reconciledOrders) {
    const list = byCheckout.get(ord.checkoutRootKey) ?? [];
    list.push(ord);
    byCheckout.set(ord.checkoutRootKey, list);
  }

  // Build entity lookup indexes & last delivery dates from metaRows
  const adIds = new Set<string>();
  const adsetIds = new Set<string>();
  const campaignIds = new Set<string>();
  const adByName = new Map<string, { adId: string; adsetId: string | null; campaignId: string }>();
  const adsetByName = new Map<string, { adsetId: string; campaignId: string }>();
  const campaignByName = new Map<string, string>();
  const adHierarchy = new Map<string, { adsetId: string | null; campaignId: string }>();
  const adsetHierarchy = new Map<string, { campaignId: string }>();
  const campaignDeliveryRange = new Map<string, { min: string; max: string }>();

  for (const row of metaRows) {
    if (row.campaignId) {
      campaignIds.add(row.campaignId);
      const cn = normalizeNameKey(row.campaignName);
      if (cn) campaignByName.set(cn, row.campaignId);
      const curRange = campaignDeliveryRange.get(row.campaignId);
      if (!curRange) {
        campaignDeliveryRange.set(row.campaignId, { min: row.date, max: row.date });
      } else {
        if (row.date < curRange.min) curRange.min = row.date;
        if (row.date > curRange.max) curRange.max = row.date;
      }
    }
    if (row.adsetId) {
      adsetIds.add(row.adsetId);
      adsetHierarchy.set(row.adsetId, { campaignId: row.campaignId });
      const asn = normalizeNameKey(row.adsetName);
      if (asn) adsetByName.set(asn, { adsetId: row.adsetId, campaignId: row.campaignId });
    }
    if (row.adId) {
      adIds.add(row.adId);
      adHierarchy.set(row.adId, { adsetId: row.adsetId, campaignId: row.campaignId });
      const adn = normalizeNameKey(row.adName);
      if (adn) {
        adByName.set(adn, {
          adId: row.adId,
          adsetId: row.adsetId,
          campaignId: row.campaignId,
        });
      }
    }
  }

  const out: ConsolidatedCheckout[] = [];

  for (const [checkoutRootKey, items] of byCheckout.entries()) {
    const sorted = [...items].sort((a, b) => {
      const aMain = a.itemRole === "main" ? 0 : 1;
      const bMain = b.itemRole === "main" ? 0 : 1;
      if (aMain !== bMain) return aMain - bMain;
      return b.grossAmount - a.grossAmount;
    });

    const primary = sorted[0];
    const hasApproved = items.some((i) => i.isCountedApproved);
    const hasPending = items.some((i) => i.isPendingPayment);
    const hasChargeback = items.some((i) => i.status.toLowerCase() === "chargeback");
    const hasRefund = items.some((i) => i.isRefundedOrChargeback);

    let status: ConsolidatedCheckout["status"] = "other";
    if (hasApproved) status = "approved";
    else if (hasChargeback) status = "chargeback";
    else if (hasRefund) status = "refunded";
    else if (hasPending) status = "pending";

    const grossTotal = roundMoney(items.reduce((acc, i) => acc + Number(i.grossAmount || 0), 0));
    const netTotal = roundMoney(items.reduce((acc, i) => acc + i.netRealized, 0));
    const pendingTotal = roundMoney(
      items.reduce((acc, i) => acc + (i.isPendingPayment ? Number(i.netAmount || i.grossAmount || 0) : 0), 0),
    );
    const resolvedNet = status === "pending" ? pendingTotal : netTotal;

    const bumpItemsCount = items.filter(
      (i, idx) => idx > 0 || i.itemRole === "bump" || i.itemRole === "upsell",
    ).length;

    const eventDate = saoPauloDateKey(primary.createdAt);

    // Resolve UTM / entity linkage
    const trackingHolder = items.find((i) => i.hasAnyUtmOrTracking) ?? primary;
    let matchedCampaignId: string | null = null;
    let matchedAdsetId: string | null = null;
    let matchedAdId: string | null = null;

    if (trackingHolder.parsedAdId && adIds.has(trackingHolder.parsedAdId)) {
      matchedAdId = trackingHolder.parsedAdId;
      const h = adHierarchy.get(matchedAdId);
      if (h) {
        matchedAdsetId = h.adsetId;
        matchedCampaignId = h.campaignId;
      }
    } else if (trackingHolder.parsedAdName) {
      const nKey = normalizeNameKey(trackingHolder.parsedAdName);
      const found = nKey ? adByName.get(nKey) : undefined;
      if (found) {
        matchedAdId = found.adId;
        matchedAdsetId = found.adsetId;
        matchedCampaignId = found.campaignId;
      }
    }

    if (!matchedAdsetId) {
      if (trackingHolder.parsedAdsetId && adsetIds.has(trackingHolder.parsedAdsetId)) {
        matchedAdsetId = trackingHolder.parsedAdsetId;
        matchedCampaignId = adsetHierarchy.get(matchedAdsetId)?.campaignId ?? null;
      } else if (trackingHolder.parsedAdsetName) {
        const nKey = normalizeNameKey(trackingHolder.parsedAdsetName);
        const found = nKey ? adsetByName.get(nKey) : undefined;
        if (found) {
          matchedAdsetId = found.adsetId;
          matchedCampaignId = found.campaignId;
        }
      }
    }

    if (!matchedCampaignId) {
      if (trackingHolder.parsedCampaignId && campaignIds.has(trackingHolder.parsedCampaignId)) {
        matchedCampaignId = trackingHolder.parsedCampaignId;
      } else if (trackingHolder.parsedCampaignName) {
        const nKey = normalizeNameKey(trackingHolder.parsedCampaignName);
        matchedCampaignId = nKey ? (campaignByName.get(nKey) ?? null) : null;
      }
    }

    // Attribution window check: only attribute to campaign if delivery existed within N days before order
    let withinAttributionWindow = true;
    if (matchedCampaignId && attributionWindowDays > 0) {
      const range = campaignDeliveryRange.get(matchedCampaignId);
      if (range) {
        const deltaAfterLastDelivery = daysBetweenIso(range.max, eventDate);
        const deltaBeforeFirstDelivery = daysBetweenIso(eventDate, range.min);
        if (deltaAfterLastDelivery > attributionWindowDays || deltaBeforeFirstDelivery > 1) {
          withinAttributionWindow = false;
        }
      }
    }

    const attributionState: ConsolidatedCheckout["attributionState"] =
      matchedCampaignId && withinAttributionWindow
        ? "matched_entity"
        : trackingHolder.hasAnyUtmOrTracking
          ? "utm_unmatched"
          : "unattributed";

    out.push({
      checkoutRootKey,
      platform: primary.platform,
      date: eventDate,
      createdAt: primary.createdAt,
      status,
      paymentMethod: primary.paymentMethod ?? null,
      grossTotal,
      netTotal: resolvedNet,
      itemsCount: items.length,
      hasBumpOrUpsell: items.length > 1 || items.some((i) => i.itemRole === "bump" || i.itemRole === "upsell"),
      bumpItemsCount,
      mainProductName: primary.productName,
      parsedCampaignName: trackingHolder.parsedCampaignName,
      parsedCampaignId: trackingHolder.parsedCampaignId,
      parsedAdsetName: trackingHolder.parsedAdsetName,
      parsedAdsetId: trackingHolder.parsedAdsetId,
      parsedAdName: trackingHolder.parsedAdName,
      parsedAdId: trackingHolder.parsedAdId,
      hasAnyUtmOrTracking: trackingHolder.hasAnyUtmOrTracking,
      matchedCampaignId: withinAttributionWindow ? matchedCampaignId : null,
      matchedAdsetId: withinAttributionWindow ? matchedAdsetId : null,
      matchedAdId: withinAttributionWindow ? matchedAdId : null,
      attributionState,
    });
  }

  return out;
}

export function resolveOutboundAvailability(rows: DiagnosticRawMetaRow[]): {
  sum: number | null;
  state: DataAvailabilityState;
} {
  if (rows.length === 0) {
    return { sum: null, state: "missing" };
  }
  const hasAnyNonNull = rows.some(
    (r) => r.outboundClicks !== null && r.outboundClicks !== undefined,
  );
  if (!hasAnyNonNull) {
    return { sum: null, state: "missing" };
  }
  const sum = rows.reduce((acc, r) => acc + Number(r.outboundClicks ?? 0), 0);
  return {
    sum,
    state: sum === 0 ? "real_zero" : "ok",
  };
}
