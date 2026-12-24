import test from "node:test";
import assert from "node:assert/strict";
import { checkPixelConnection } from "@/lib/meta/pixel-connection";

const id = "1234567890";
const token = "synthetic-test-secret";
const mock = (status: number, data: unknown): typeof fetch =>
  async () => new Response(JSON.stringify(data), { status });

test("only reads the official pixel ID using the Authorization header", async () => {
  const result = await checkPixelConnection(id, token, async (url, init) => {
    assert.equal(url, `https://graph.facebook.com/v21.0/${id}?fields=id`);
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${token}`);
    assert.equal(init?.body, undefined);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    return new Response(JSON.stringify({ id }));
  });
  assert.equal(result.status, "readable");
  assert.ok(!JSON.stringify(result).includes(token));
});

test("missing token and invalid ID make no external request", async () => {
  const never: typeof fetch = async () => { throw new Error("called unexpectedly"); };
  assert.equal((await checkPixelConnection(id, null, never)).status, "missing_token");
  assert.equal((await checkPixelConnection("../evil", token, never)).status, "invalid_id");
});

test("OAuth rejection strips raw Graph errors and secrets", async () => {
  const result = await checkPixelConnection(id, token, mock(400, { error: { code: 190, message: token } }));
  assert.deepEqual(result, { pixelId: id, httpStatus: 400, metaCode: 190, status: "auth_rejected" });
});

test("permission errors are inconclusive for write-only CAPI tokens", async () => {
  assert.equal((await checkPixelConnection(id, token, mock(403, { error: { code: 200 } }))).status, "access_unconfirmed");
});

test("rate limits, malformed success and upstream errors are distinct", async () => {
  assert.equal((await checkPixelConnection(id, token, mock(429, {}))).status, "rate_limited");
  assert.equal((await checkPixelConnection(id, token, mock(400, { error: { code: 4 } }))).status, "rate_limited");
  assert.equal((await checkPixelConnection(id, token, mock(200, { id: "wrong" }))).status, "unavailable");
  assert.equal((await checkPixelConnection(id, token, mock(502, { error: { code: 2 } }))).status, "unavailable");
});

test("network failures are sanitized", async () => {
  const result = await checkPixelConnection(id, token, async () => { throw new Error(token); });
  assert.deepEqual(result, { pixelId: id, status: "unavailable" });
});
