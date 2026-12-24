import test from "node:test";
import assert from "node:assert/strict";
import { isFunnelTest, skippedPurchaseStatus, readCapiDiagnostic, summarizeCapiResponse } from "@/lib/meta/capi-diagnostic";

const id = "1234567890";
const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test("only approved non-test purchases qualify", () => {
  assert.equal(skippedPurchaseStatus("pending", {}), "skipped_pending");
  assert.equal(skippedPurchaseStatus("approved", { utmTerm: "rrbfy_test_abcd1234" }), "skipped_test");
  assert.equal(skippedPurchaseStatus("approved", { sck: "FB|CampanhaTesteUtms" }), "skipped_test");
  assert.equal(skippedPurchaseStatus("approved", {}), null);
  assert.equal(isFunnelTest({ xcod: "track|rrbfy_test_abcd1234" }), true);
});

test("only a successful response acknowledging one event is accepted", async () => {
  const ok = await summarizeCapiResponse(id, response(200, { events_received: 1 }));
  assert.deepEqual(ok, { event: "Purchase", pixelId: id, status: "accepted", httpStatus: 200, eventsReceived: 1 });
  assert.equal((await summarizeCapiResponse(id, response(200, { events_received: 0 }))).status, "inconclusive");
  assert.equal((await summarizeCapiResponse(id, response(200, {}))).status, "inconclusive");
});

test("API rejection does not expose error messages or tokens", async () => {
  const result = await summarizeCapiResponse(id, response(400, { error: { code: 100, message: "secret email token", error_data: { value: "private" } } }));
  assert.deepEqual(result, { event: "Purchase", pixelId: id, status: "rejected", httpStatus: 400, metaCode: 100 });
  assert.equal((await summarizeCapiResponse(id, response(200, { error: { code: 190 }, events_received: 1 }))).status, "rejected");
});

test("rate limits and upstream failures are unavailable", async () => {
  assert.equal((await summarizeCapiResponse(id, null)).status, "unavailable");
  assert.equal((await summarizeCapiResponse(id, response(429, {}))).status, "unavailable");
  assert.equal((await summarizeCapiResponse(id, response(503, {}))).status, "unavailable");
});

test("history response is an allowlist, not a raw webhook payload", () => {
  assert.deepEqual(readCapiDiagnostic({ event: "Purchase", status: "accepted", pixelId: id, eventsReceived: 1, token: "private", email: "private", dashboardId: "private" }), { event: "Purchase", status: "accepted", pixelId: id, eventsReceived: 1 });
  assert.equal(readCapiDiagnostic({ event: "Purchase", status: "forged" }), null);
  assert.equal(readCapiDiagnostic({ event: "Purchase", status: "accepted", pixelId: "secret" })?.pixelId, null);
});
