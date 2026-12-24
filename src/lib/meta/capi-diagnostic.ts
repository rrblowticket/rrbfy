import { extractTestShortId } from "@/lib/tracking/sck";

export const CAPI_LOG_EVENT = "RRBFY_CAPI_DIAGNOSTIC";

export type CapiDiagnosticStatus =
  | "accepted"
  | "rejected"
  | "unavailable"
  | "inconclusive"
  | "skipped_pending"
  | "skipped_test"
  | "skipped_no_pixel"
  | "skipped_test_code"
  | "skipped_invalid_pixel";

export type CapiDiagnostic = {
  event: "Purchase";
  status: CapiDiagnosticStatus;
  pixelId: string | null;
  httpStatus?: number;
  metaCode?: number;
  eventsReceived?: number;
};

type TrackingFields = {
  utmTerm?: string | null;
  utmCampaign?: string | null;
  sck?: string | null;
  xcod?: string | null;
};

export function isFunnelTest(fields: TrackingFields): boolean {
  return Boolean(extractTestShortId(fields.utmTerm, fields.sck, fields.xcod)) ||
    [fields.utmCampaign, fields.sck, fields.xcod].some((v) => /CampanhaTesteUtms|rrbfy_test_/i.test(v ?? ""));
}

export function skippedPurchaseStatus(orderStatus: string, fields: TrackingFields): CapiDiagnosticStatus | null {
  if (isFunnelTest(fields)) return "skipped_test";
  if (orderStatus !== "approved") return "skipped_pending";
  return null;
}

// Never retain raw error text, request data, customer details, or identifiers of orders.
const statuses: readonly CapiDiagnosticStatus[] = [
  "accepted", "rejected", "unavailable", "inconclusive", "skipped_pending",
  "skipped_test", "skipped_no_pixel", "skipped_test_code", "skipped_invalid_pixel",
];

function numberField(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function readCapiDiagnostic(value: unknown): CapiDiagnostic | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.event !== "Purchase" || !statuses.includes(row.status as CapiDiagnosticStatus)) return null;
  const pixelId = typeof row.pixelId === "string" && /^\d{5,32}$/.test(row.pixelId) ? row.pixelId : null;
  const result: CapiDiagnostic = { event: "Purchase", status: row.status as CapiDiagnosticStatus, pixelId };
  for (const key of ["httpStatus", "metaCode", "eventsReceived"] as const) {
    const num = numberField(row[key]);
    if (num !== undefined) result[key] = num;
  }
  return result;
}

export async function summarizeCapiResponse(pixelId: string, response: Response | null): Promise<CapiDiagnostic> {
  const base: CapiDiagnostic = { event: "Purchase", pixelId, status: "unavailable" };
  if (!response) return base;
  const raw: unknown = await response.json().catch(() => null);
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const error = body.error && typeof body.error === "object" ? body.error as Record<string, unknown> : {};
  const received = numberField(body.events_received);
  const code = numberField(error.code);
  return {
    ...base,
    httpStatus: response.status,
    ...(received !== undefined ? { eventsReceived: received } : {}),
    ...(code !== undefined ? { metaCode: code } : {}),
    status: response.status >= 500 || response.status === 429
      ? "unavailable"
      : !response.ok || Boolean(body.error)
        ? "rejected"
        : received === 1 ? "accepted" : "inconclusive",
  };
}
