import "server-only";
import { getTrackingSigningSecret } from "@/lib/tracking/install-signature";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

// Server-only proof: users may read/write their own legacy event history via RLS,
// so an unsigned payload marker is not reliable confirmation of an inbound test.
type Proof = { config_id: string; event_type: string; received_at: string; nonce: string; signature: string };
function signature(proof: Omit<Proof,"signature">, secret: string) {
  return createHmac("sha256", secret).update(JSON.stringify(["webhook-test-v1",proof.config_id,proof.event_type,proof.received_at,proof.nonce])).digest("hex");
}
export function stampWebhookTest(payload: Record<string,unknown>, configId: string, eventType: string, secret = getTrackingSigningSecret()) {
  if (!secret) return null;
  const proof = {config_id:configId,event_type:eventType,received_at:new Date().toISOString(),nonce:randomUUID()};
  return {...payload,__rrbfy_webhook_test:{...proof,signature:signature(proof,secret)}};
}
export function verifyWebhookTest(value: unknown, configId: string, eventType: string, secret = getTrackingSigningSecret()): Proof|null {
  if (!secret || !value || typeof value !== "object") return null;
  const proof = value as Partial<Proof>;
  if (proof.config_id !== configId || proof.event_type !== eventType || typeof proof.received_at !== "string" ||
      !Number.isFinite(Date.parse(proof.received_at)) || typeof proof.nonce !== "string" ||
      typeof proof.signature !== "string" || !/^[0-9a-f]{64}$/.test(proof.signature)) return null;
  const expected = signature({config_id:configId,event_type:eventType,received_at:proof.received_at,nonce:proof.nonce},secret);
  return timingSafeEqual(Buffer.from(proof.signature,"hex"),Buffer.from(expected,"hex")) ? proof as Proof : null;
}
