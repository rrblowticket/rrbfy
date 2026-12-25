import assert from "node:assert/strict";
import test from "node:test";
import { sendPurchaseOnce, type ClaimOutcome, type PurchaseDeliveryResult } from "../src/lib/webhooks/purchase-delivery.ts";

function harness() {
  let reserved = false, calls = 0;
  const results: PurchaseDeliveryResult[] = [];
  const claim = async (): Promise<ClaimOutcome> => {
    if (reserved) return "duplicate";
    reserved = true;
    return "claimed";
  };
  const run = (response: () => Promise<Response>) => sendPurchaseOnce(claim, async () => { calls++; return response(); }, async r => {results.push(r);});
  return { run, results, calls: () => calls };
}
test("concurrent duplicate notifications claim only once", async () => {
  const h = harness();
  const out = await Promise.all(Array.from({length:12}, () => h.run(async () => Response.json({events_received:1}))));
  assert.equal(h.calls(),1);
  assert.equal(out.filter(x=>x==="sent").length,1);
  assert.equal(out.filter(x=>x==="duplicate").length,11);
});
test("Meta rejection is recorded but never silently retried", async () => {
  const h = harness();
  assert.equal(await h.run(async()=>Response.json({error:{}},{status:400})),"rejected");
  assert.equal(await h.run(async()=>Response.json({events_received:1})),"duplicate");
  assert.equal(h.calls(),1);
  assert.equal(h.results[0].http_status,400);
});
test("timeout remains uncertain without another dispatch", async () => {
  const h = harness();
  assert.equal(await h.run(async()=>{throw new Error("timeout");}),"uncertain");
  assert.equal(await h.run(async()=>Response.json({events_received:1})),"duplicate");
});
test("HTTP 200 without accepted events is not called sent", async () => {
  const h = harness();
  assert.equal(await h.run(async()=>Response.json({events_received:0})),"uncertain");
});
test("unavailable storage fails closed before calling Meta", async () => {
  let calls=0;
  const result=await sendPurchaseOnce(async()=> "unavailable",async()=>{calls++; return Response.json({events_received:1});},async()=>{});
  assert.equal(result,"unavailable");
  assert.equal(calls,0);
});

import fs from "node:fs";
test("webhook enforces Hotmart header and exact token matching",()=>{
 const src=fs.readFileSync("src/app/api/webhooks/[platform]/route.ts","utf8");
 assert.match(src,/\.eq\("secret_token", token\)/);
 assert.doesNotMatch(src,/\.or\(.*secret_token/);
 assert.match(src,/request\.headers\.get\("x-hotmart-hottok"\) !== config\.hottok/);
 assert.match(src,/utmCampaign: orderRowBase\.utm_campaign/);
});
