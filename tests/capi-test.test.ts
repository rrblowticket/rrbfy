import assert from "node:assert/strict";
import test from "node:test";
import { sendCapiTest } from "../src/lib/meta/capi-test";

const input = { pixelId: "1234567890", accessToken: "synthetic-secret-token", testEventCode: "TEST12345", sourceUrl: "https://example.invalid/integracoes", userAgent: "RRBFY-Test" };
test("sends exactly one diagnostic with test code and synthetic data only", async () => {
  let calls = 0;
  const transport: typeof fetch = async (url, init) => {
    calls++;
    assert.equal(url, "https://graph.facebook.com/v21.0/1234567890/events");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-secret-token");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.test_event_code, "TEST12345");
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].event_name, "RRBFYDiagnostic");
    assert.equal(body.data[0].event_source_url, input.sourceUrl);
    assert.equal(body.data[0].custom_data, undefined);
    assert.match(body.data[0].user_data.em[0], /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(body).includes(input.accessToken));
    return Response.json({ events_received: 1, fbtrace_id: "ABC123" });
  };
  const result = await sendCapiTest(input, transport);
  assert.equal(result.status, "accepted");
  assert.equal(result.eventsReceived, 1);
  assert.equal(calls, 1);
});
test("missing test code, multiple IDs or invalid URL prevent requests", async () => {
  const transport: typeof fetch = async () => { throw new Error("must not send"); };
  for (const invalid of [{ testEventCode: "" }, { pixelId: "123456,789012" }, { sourceUrl: "https://example.invalid/product" }]) {
    assert.equal((await sendCapiTest({ ...input, ...invalid }, transport)).status, "invalid_configuration");
  }
});
test("sanitizes Meta errors and does not leak raw response", async () => {
  const result = await sendCapiTest(input, async () => Response.json({ error: { code: 190, error_subcode: 1, message: "synthetic-secret-token" } }, { status: 400 }));
  assert.equal(result.status, "rejected");
  assert.equal(result.metaCode, 190);
  assert.ok(!JSON.stringify(result).includes("synthetic-secret-token"));
});
test("2xx without acknowledgment and network timeout are not accepted", async () => {
  assert.equal((await sendCapiTest(input, async () => Response.json({ events_received: 0 }))).status, "unavailable");
  assert.equal((await sendCapiTest(input, async () => { throw new Error("network"); })).status, "unavailable");
});
