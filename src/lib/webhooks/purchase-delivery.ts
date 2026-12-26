export type PurchaseDeliveryResult = {
  status: "sent" | "rejected" | "uncertain";
  http_status: number | null;
  events_received: number | null;
};

export type ClaimOutcome = "claimed" | "duplicate" | "unavailable";

export async function sendPurchaseOnce(
  claim: () => Promise<ClaimOutcome>,
  deliver: () => Promise<Response>,
  finish: (result: PurchaseDeliveryResult) => Promise<void>,
): Promise<ClaimOutcome | PurchaseDeliveryResult["status"]> {
  const claimed = await claim();
  if (claimed !== "claimed") return claimed;

  // An ambiguous outcome is deliberately not retried automatically. A crash
  // or timeout may mean Meta accepted the event but we could not record it.
  const result: PurchaseDeliveryResult = {
    status: "uncertain", http_status: null, events_received: null,
  };
  try {
    const res = await deliver();
    result.http_status = res.status;
    const body = await res.json().catch(() => null) as { events_received?: unknown } | null;
    const received = body?.events_received;
    result.events_received = typeof received === "number" && Number.isInteger(received) && received >= 0 ? received : null;
    if (res.ok && (result.events_received ?? 0) > 0) result.status = "sent";
    else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) result.status = "rejected";
  } catch {
    // A transport error cannot prove non-delivery.
  }
  await finish(result);
  return result.status;
}
