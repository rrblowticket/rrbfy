import { createHash, randomUUID } from "node:crypto";

export const CAPI_TEST_EVENT = "RRBFYDiagnostic";
export const CAPI_TEST_PURCHASE = "Purchase";
export type CapiTestStatus = "accepted" | "rejected" | "unavailable" | "invalid_configuration";
export type CapiTestResult = {
  status: CapiTestStatus;
  eventId?: string;
  httpStatus?: number;
  metaCode?: number;
  metaSubcode?: number;
  eventsReceived?: number;
  traceId?: string;
};

export function validCapiTestCode(code: string): boolean {
  return /^TEST[A-Z0-9]{1,64}$/i.test(code);
}

type TestInput = {
  pixelId: string;
  accessToken: string;
  testEventCode: string;
  sourceUrl: string;
  userAgent: string;
  simulatedPurchase?: boolean;
};

// Deliberately independent from sales/webhooks. No actual buyer data or real purchase.
export async function sendCapiTest(input: TestInput, transport: typeof fetch = fetch): Promise<CapiTestResult> {
  const pixelId = input.pixelId.trim();
  const token = input.accessToken.trim();
  const code = input.testEventCode.trim();
  if (!/^\d{5,32}$/.test(pixelId) || !token || !validCapiTestCode(code) || !input.userAgent.trim()) {
    return { status: "invalid_configuration" };
  }
  let source: URL;
  try { source = new URL(input.sourceUrl); } catch { return { status: "invalid_configuration" }; }
  if (source.protocol !== "https:" || source.username || source.password || source.search || source.hash || source.pathname !== "/integracoes") {
    return { status: "invalid_configuration" };
  }
  const eventId = (input.simulatedPurchase ? "rrbfy_sim_purchase_" : "rrbfy_test_") + randomUUID();
  // Synthetic identity, unique to this diagnostic. Never derive from a real user/customer.
  const syntheticId = createHash("sha256").update(eventId).digest("hex");
  const syntheticEmail = createHash("sha256").update(eventId + "@example.invalid").digest("hex");
  const body = {
    test_event_code: code,
    data: [{
      event_name: input.simulatedPurchase ? CAPI_TEST_PURCHASE : CAPI_TEST_EVENT,
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventId,
      action_source: "website",
      event_source_url: source.href,
      ...(input.simulatedPurchase ? {custom_data:{ currency:"BRL", value:0, content_name:"RRBFY — Purchase simulado (teste)", order_id:eventId }} : {}),
      user_data: {
        external_id: [syntheticId],
        em: [syntheticEmail],
        client_user_agent: input.userAgent.slice(0, 512),
      },
    }],
  };

  try {
    const response = await transport(`https://graph.facebook.com/v21.0/${pixelId}/events`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    const payload: unknown = await response.json().catch(() => null);
    const result = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    const error = result.error && typeof result.error === "object" ? result.error as Record<string, unknown> : {};
    const details: CapiTestResult = {
      status: "unavailable",
      eventId,
      httpStatus: response.status,
      ...(typeof error.code === "number" ? { metaCode: error.code } : {}),
      ...(typeof error.error_subcode === "number" ? { metaSubcode: error.error_subcode } : {}),
      ...(typeof result.events_received === "number" ? { eventsReceived: result.events_received } : {}),
      ...(typeof result.fbtrace_id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(result.fbtrace_id) ? { traceId: result.fbtrace_id } : {}),
    };
    if (response.status >= 500 || response.status === 429) return details;
    if (!response.ok || result.error) return { ...details, status: "rejected" };
    if (result.events_received === 1) return { ...details, status: "accepted" };
    // A 2xx is not proof of receipt without explicit acknowledgment.
    return details;
  } catch {
    // No retry: an interrupted response may have already reached Meta.
    return { status: "unavailable", eventId };
  }
}
