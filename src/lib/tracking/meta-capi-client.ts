export const META_GRAPH_VERSION = "v21.0";

export type MetaCapiClassification =
  | "accepted"
  | "auth_rejected"
  | "validation_error"
  | "rate_limited"
  | "unavailable";

export type MetaCapiDeliveryResponse = {
  ok: boolean;
  classification: MetaCapiClassification;
  httpStatus?: number;
  eventsReceived?: number;
  metaErrorCode?: number;
  metaErrorSubcode?: number;
  fbtraceId?: string;
};

export type PostMetaCapiInput = {
  pixelId: string;
  accessToken: string;
  payload: Record<string, unknown>;
  timeoutMs?: number;
  transport?: typeof fetch;
};

const PIXEL_ID_RE = /^\d{5,32}$/;
const FBTRACE_RE = /^[a-zA-Z0-9_-]{1,100}$/;

/**
 * Shared server-only Meta Conversions API (CAPI) HTTP client.
 *
 * Lives under `src/lib/tracking/` so Meta Marketing/Ads modules under
 * `src/lib/meta/` stay strictly read-only. Never returns raw Meta error
 * messages or access tokens.
 */
export async function postMetaCapiEvents(
  input: PostMetaCapiInput,
): Promise<MetaCapiDeliveryResponse> {
  const pixelId = input.pixelId.trim();
  const accessToken = input.accessToken.trim();
  if (!PIXEL_ID_RE.test(pixelId) || !accessToken) {
    return {
      ok: false,
      classification: "validation_error",
    };
  }

  const transport = input.transport ?? fetch;
  const timeoutMs = input.timeoutMs ?? 12000;
  const endpoint = `https://graph.facebook.com/${META_GRAPH_VERSION}/${pixelId}/events`;

  try {
    const response = await transport(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input.payload),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });

    const raw: unknown = await response.json().catch(() => null);
    const body =
      raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const errObj =
      body.error && typeof body.error === "object"
        ? (body.error as Record<string, unknown>)
        : {};

    const eventsReceived =
      typeof body.events_received === "number" &&
      Number.isInteger(body.events_received) &&
      body.events_received >= 0
        ? body.events_received
        : undefined;
    const metaErrorCode =
      typeof errObj.code === "number" ? errObj.code : undefined;
    const metaErrorSubcode =
      typeof errObj.error_subcode === "number"
        ? errObj.error_subcode
        : undefined;
    const fbtraceId =
      typeof body.fbtrace_id === "string" && FBTRACE_RE.test(body.fbtrace_id)
        ? body.fbtrace_id
        : undefined;

    const base: Omit<MetaCapiDeliveryResponse, "ok" | "classification"> = {
      httpStatus: response.status,
      ...(eventsReceived !== undefined ? { eventsReceived } : {}),
      ...(metaErrorCode !== undefined ? { metaErrorCode } : {}),
      ...(metaErrorSubcode !== undefined ? { metaErrorSubcode } : {}),
      ...(fbtraceId !== undefined ? { fbtraceId } : {}),
    };

    if (response.status === 429) {
      return { ok: false, classification: "rate_limited", ...base };
    }
    if (response.status >= 500 || response.status === 408) {
      return { ok: false, classification: "unavailable", ...base };
    }
    if (
      response.status === 401 ||
      response.status === 403 ||
      metaErrorCode === 190 ||
      metaErrorCode === 10 ||
      metaErrorCode === 200
    ) {
      return { ok: false, classification: "auth_rejected", ...base };
    }
    if (!response.ok || body.error) {
      return { ok: false, classification: "validation_error", ...base };
    }
    if ((eventsReceived ?? 0) >= 1) {
      return { ok: true, classification: "accepted", ...base };
    }
    // A 2xx response without explicit events_received >= 1 is not proof of delivery.
    return { ok: false, classification: "unavailable", ...base };
  } catch {
    return { ok: false, classification: "unavailable" };
  }
}
