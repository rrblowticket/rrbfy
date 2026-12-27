import assert from "node:assert/strict";
import test from "node:test";
import { acceptedDelivery, summarizeDelivery } from "@/lib/tracking/test-receipts";
import { stampWebhookTest, verifyWebhookTest } from "@/lib/tracking/webhook-test-proof";

const at="2026-12-26T21:00:00Z";
const row={pixel_id:"12345",channel:"server",delivery_status:"accepted",http_status:200,events_received:1,created_at:at};

test("receipt proof binds authenticated configuration and event; unsigned or forged receipts fail",()=>{
  const payload=stampWebhookTest({__rrbfy_webhook_test:{config_id:"forged"}},"configA","PURCHASE_APPROVED","test-only-key")!;
  const proof=payload.__rrbfy_webhook_test;
  assert.ok(verifyWebhookTest(proof,"configA","PURCHASE_APPROVED","test-only-key"));
  assert.equal(verifyWebhookTest(proof,"configB","PURCHASE_APPROVED","test-only-key"),null);
  assert.equal(verifyWebhookTest(proof,"configA","PURCHASE_COMPLETE","test-only-key"),null);
  assert.equal(verifyWebhookTest({...proof,received_at:"2027-01-01T00:00:00Z"},"configA","PURCHASE_APPROVED","test-only-key"),null);
  assert.equal(verifyWebhookTest({config_id:"configA"},"configA","PURCHASE_APPROVED","test-only-key"),null);
});

test("CAPI proof requires server HTTP success and accepted event count",()=>{
  assert.equal(acceptedDelivery(row),true);
  for(const bad of [{...row,channel:"browser"},{...row,http_status:400},{...row,events_received:0},{...row,delivery_status:"captured"}]) assert.equal(acceptedDelivery(bad),false);
});
test("CAPI status distinguishes all targets, rejection, rotation and partial confirmation",()=>{
  assert.equal(summarizeDelivery(["12345"],[row],at).status,"accepted");
  assert.equal(summarizeDelivery(["12345","67890"],[row],at).status,"partial");
  assert.equal(summarizeDelivery(["67890"],[row],at).status,"pending");
  assert.equal(summarizeDelivery(["12345"],[row],"2026-12-26T22:00:00Z").status,"pending");
  assert.equal(summarizeDelivery(["12345"],[row],null).status,"pending");
  assert.equal(summarizeDelivery(["12345"],[row,{...row,delivery_status:"rejected",http_status:400,events_received:0,created_at:"2026-12-26T21:01:00Z"}],at).status,"rejected");
});
