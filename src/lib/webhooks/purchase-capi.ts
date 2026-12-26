import { isIP } from "node:net";
import { extractTestShortId } from "@/lib/tracking/sck";
import { sanitizeEventSourceUrl } from "@/lib/tracking/domains";
import { validateFbc, validateFbp } from "@/lib/tracking/universal-pixel";
import type { NormalizedOrder } from "@/lib/webhooks/normalize";

export type PurchasePixelCandidate = {
  id: string;
  pixel_id: string;
  access_token: string | null;
  pixel_credentials?: unknown;
  validated_pixel_ids?: string[] | null;
  product_name: string | null;
  test_event_code: string | null;
  dashboard_id?: string | null;
  delivery_method?: string | null;
  purchase_send_mode?: string | null;
  purchase_value_mode?: string | null;
  is_dedicated_test?: boolean | null;
  status?: string | null;
};

export type VerifiedPurchaseContext = {
  source_url: string;
  user_agent?: string | null;
  client_ip_address?: string | null;
  fbp?: string | null;
  fbc?: string | null;
};

export type PurchasePixelSelection =
  | { kind: "selected"; pixels: PurchasePixelCandidate[]; reason: "context_match" | "product_match" | "single_default" | "dedicated_test" }
  | { kind: "ambiguous"; candidates: PurchasePixelCandidate[]; reason: "multiple_default_pixels" }
  | { kind: "none"; reason: "no_eligible_pixel" };

const META_MAX_EVENT_AGE_SEC = 7 * 24 * 60 * 60; // 7 days official CAPI limit
const TEST_CODE_RE = /^TEST[A-Z0-9]{1,64}$/i;

export function isFunnelTestOrder(
  order: Pick<NormalizedOrder, "utmTerm" | "utmCampaign" | "sck" | "xcod">,
): boolean {
  return (
    Boolean(extractTestShortId(order.utmTerm, order.sck, order.xcod)) ||
    (order.utmCampaign ?? "").startsWith("CampanhaTesteUtms") ||
    (order.sck ?? "").includes("CampanhaTesteUtms") ||
    (order.xcod ?? "").includes("CampanhaTesteUtms")
  );
}

/**
 * Explicitly routes Purchase events to authorized Meta pixels within the resolved dashboard.
 *
 * Key safety invariants (Etapa 6 + Etapa Adicional):
 * - Having a leftover `test_event_code` on a normal production pixel NEVER blocks or redirects
 *   real production purchases!
 * - Synthetic funnel test orders ONLY target pixels explicitly marked `is_dedicated_test === true`
 *   (with a valid `TEST...` code). They NEVER fire into production pixels.
 * - Multiple blank-product production pixels without an explicit product match or verified
 *   server-side attribution context (`rctx_...`) are flagged `ambiguous` instead of broadcasting
 *   every sale to every pixel blindly.
 */
export function selectAuthorizedPixelsForOrder(input: {
  pixels: PurchasePixelCandidate[];
  orderProductName: string;
  resolvedDashboardId: string;
  isTestOrder: boolean;
  verifiedContextPixelConfigId?: string | null;
}): PurchasePixelSelection {
  const orderProdNorm = input.orderProductName.trim().toLowerCase();

  const eligible = input.pixels.filter((px) => {
    if (px.status && px.status !== "active") return false;
    if (px.dashboard_id !== input.resolvedDashboardId) return false;
    if (px.delivery_method === "browser") return false;
    const hasToken =
      Boolean(px.access_token?.trim()) ||
      (Array.isArray(px.pixel_credentials) &&
        px.pixel_credentials.some(
          (c) =>
            c &&
            typeof c === "object" &&
            typeof (c as { access_token?: unknown }).access_token === "string" &&
            (c as { access_token: string }).access_token.trim().length > 0,
        ));
    if (!hasToken) return false;

    if (input.isTestOrder) {
      return Boolean(
        px.is_dedicated_test &&
          px.test_event_code &&
          TEST_CODE_RE.test(px.test_event_code.trim()),
      );
    }

    // Real production orders NEVER go to dedicated test pixels.
    return !px.is_dedicated_test;
  });

  if (eligible.length === 0) {
    return { kind: "none", reason: "no_eligible_pixel" };
  }

  if (input.isTestOrder) {
    const productMatched = eligible.filter(
      (p) =>
        p.product_name &&
        p.product_name.trim().toLowerCase() === orderProdNorm,
    );
    return {
      kind: "selected",
      pixels: productMatched.length > 0 ? productMatched : eligible,
      reason: "dedicated_test",
    };
  }

  // Priority 1: Verified server-side visitor attribution context (`rctx_...`) bound to a specific pixel config
  if (input.verifiedContextPixelConfigId) {
    const ctxPixel = eligible.find((p) => p.id === input.verifiedContextPixelConfigId);
    if (ctxPixel) {
      const prodCompatible =
        !ctxPixel.product_name ||
        ctxPixel.product_name.trim().toLowerCase() === orderProdNorm;
      if (prodCompatible) {
        return {
          kind: "selected",
          pixels: [ctxPixel],
          reason: "context_match",
        };
      }
    }
  }

  // Priority 2: Explicit product_name binding
  const productMatched = eligible.filter(
    (p) =>
      p.product_name && p.product_name.trim().toLowerCase() === orderProdNorm,
  );
  if (productMatched.length > 0) {
    return {
      kind: "selected",
      pixels: productMatched,
      reason: "product_match",
    };
  }

  // Priority 3: Single default pixel (product_name empty) in this dashboard
  const defaults = eligible.filter((p) => !p.product_name?.trim());
  if (defaults.length === 1) {
    return {
      kind: "selected",
      pixels: defaults,
      reason: "single_default",
    };
  }

  // Ambiguous: 2+ blank-product active pixels in the same dashboard with no explicit context or product rule
  if (defaults.length > 1) {
    return {
      kind: "ambiguous",
      candidates: defaults,
      reason: "multiple_default_pixels",
    };
  }

  return { kind: "none", reason: "no_eligible_pixel" };
}

export function isPurchaseWithinMetaWindow(
  occurredAt: string | null | undefined,
  nowSec = Math.floor(Date.now() / 1000),
): boolean {
  if (!occurredAt) return true;
  const parsedMs = Date.parse(occurredAt);
  if (!Number.isFinite(parsedMs)) return true;
  const ts = Math.floor(parsedMs / 1000);
  return nowSec - ts <= META_MAX_EVENT_AGE_SEC;
}

/**
 * Resolves the genuine purchase event timestamp for Meta CAPI.
 * NEVER fabricates the current date for an old purchase (> 7 days) just to push it to Meta.
 * Returns `null` when the purchase is outside Meta's 7-day attribution window.
 */
export function resolvePurchaseEventTime(
  occurredAt: string | null | undefined,
  nowSec = Math.floor(Date.now() / 1000),
): number | null {
  if (!occurredAt) return nowSec;
  const parsedMs = Date.parse(occurredAt);
  if (!Number.isFinite(parsedMs)) return nowSec;
  const ts = Math.floor(parsedMs / 1000);
  if (ts > nowSec + 60) return nowSec;
  if (nowSec - ts > META_MAX_EVENT_AGE_SEC) return null;
  return ts;
}

export function buildPurchaseCapiPayload(input: {
  order: Pick<
    NormalizedOrder,
    "externalOrderId" | "productName" | "grossAmount" | "netAmount" | "occurredAt"
  >;
  pixel: Pick<
    PurchasePixelCandidate,
    "purchase_value_mode" | "is_dedicated_test" | "test_event_code"
  >;
  isTestOrder: boolean;
  emailHash?: string;
  verifiedContext?: VerifiedPurchaseContext | null;
  nowSec?: number;
}): Record<string, unknown> | null {
  const eventTime = resolvePurchaseEventTime(input.order.occurredAt, input.nowSec);
  if (eventTime === null) {
    return null;
  }

  const value =
    input.pixel.purchase_value_mode === "commission_only"
      ? input.order.netAmount
      : input.order.grossAmount > 0
        ? input.order.grossAmount
        : input.order.netAmount;

  const userData: Record<string, unknown> = {};
  if (input.emailHash) userData.em = [input.emailHash];

  let eventSourceUrl: string | undefined;
  if (input.verifiedContext) {
    const safeUrl = sanitizeEventSourceUrl(input.verifiedContext.source_url);
    if (safeUrl) eventSourceUrl = safeUrl.href;
    if (input.verifiedContext.user_agent?.trim()) {
      userData.client_user_agent = input.verifiedContext.user_agent.trim().slice(0, 512);
    }
    if (
      input.verifiedContext.client_ip_address &&
      isIP(input.verifiedContext.client_ip_address.trim())
    ) {
      userData.client_ip_address = input.verifiedContext.client_ip_address.trim();
    }
    const fbp = validateFbp(input.verifiedContext.fbp ?? null);
    if (fbp) userData.fbp = fbp;
    const fbc = validateFbc(input.verifiedContext.fbc ?? null);
    if (fbc) userData.fbc = fbc;
  }

  const eventData: Record<string, unknown> = {
    event_name: "Purchase",
    event_time: eventTime,
    event_id: `rrbfy_${input.order.externalOrderId}`,
    action_source: "website",
    ...(eventSourceUrl ? { event_source_url: eventSourceUrl } : {}),
    user_data: userData,
    custom_data: {
      currency: "BRL",
      value,
      content_name: input.order.productName,
      order_id: input.order.externalOrderId,
    },
  };

  const payload: Record<string, unknown> = {
    data: [eventData],
  };

  // CRITICAL SAFETY RULE:
  // test_event_code is ONLY attached for synthetic funnel test orders on explicitly
  // marked dedicated test pixels. Real production purchases NEVER include test_event_code,
  // even if a legacy test code remains stored in pixels_config.
  if (
    input.isTestOrder &&
    input.pixel.is_dedicated_test &&
    input.pixel.test_event_code &&
    TEST_CODE_RE.test(input.pixel.test_event_code.trim())
  ) {
    payload.test_event_code = input.pixel.test_event_code.trim();
  }

  return payload;
}
