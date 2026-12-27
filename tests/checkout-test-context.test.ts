import assert from "node:assert/strict";
import test from "node:test";
import {makeCheckoutTestContext,verifiedCheckoutTestContext} from "@/lib/tracking/checkout-test-context";
const id="12345678-aaaa-4aaa-aaaa-123456789abc";
const target="https://pay.hotmart.com/Q1234567?utm_source=FB&utm_campaign=Teste%7C1234567890&utm_medium=Adset%7C1234567891&utm_content=Ad%7C1234567892&utm_term=rrbfy_test_12345678&off=foo";
test("captures actual browser agent and strips query only from source_url; preserves checkout parameters",()=>{
 const r=makeCheckoutTestContext(target,id,"Real Browser/1",new Date("2026-01-01T00:00:00Z"))!;
 assert.equal(r.context.source_url,"https://pay.hotmart.com/Q1234567");
 assert.equal(r.context.user_agent,"Real Browser/1");
 const u=new URL(r.checkoutUrl);assert.equal(u.searchParams.get("off"),"foo");
 assert.match(u.searchParams.get("sck")!,/rrbfy_test_12345678$/);assert.equal(u.searchParams.get("sck"),u.searchParams.get("xcod"));
 assert.deepEqual(verifiedCheckoutTestContext(r.context,r.checkoutUrl,id,"12345678",Date.parse("2026-01-02T00:00:00Z")),r.context);
});
test("rejects non-Hotmart target, other test marker, absent agent and stale context",()=>{
 for(const u of [target.replace("pay.hotmart.com","pay.hotmart.com.evil.test"),target.replace("https:","http:"),target.replace("rrbfy_test_12345678","rrbfy_test_87654321")]) assert.equal(makeCheckoutTestContext(u,id,"Real Browser/1"),null);
 assert.equal(makeCheckoutTestContext(target,id,""),null);
 const r=makeCheckoutTestContext(target,id,"Real Browser/1", new Date("2026-01-01T00:00:00Z"))!;
 assert.equal(verifiedCheckoutTestContext(r.context,target,id,"12345678",Date.parse("2026-01-10T00:00:00Z")),null);
 assert.equal(verifiedCheckoutTestContext(r.context,target,id,"87654321",Date.parse("2026-01-02T00:00:00Z")),null);
});

import fs from "node:fs";
test("capture is authenticated, dedicated, opt-in and tied to exact dashboard and order",()=>{
 const capture=fs.readFileSync("src/app/api/tests/checkout-context/route.ts","utf8");
 assert.match(capture,/body.confirm!==true/);assert.match(capture,/auth.getUser/);
 assert.match(capture,/\.eq\("id",TEST_CONFIG_ID\)\.eq\("pixel_id",TEST_PIXEL_ID\)/);
 assert.match(capture,/request.headers.get\("user-agent"\)/);
 const webhook=fs.readFileSync("src/app/api/webhooks/[platform]/route.ts","utf8");
 assert.match(webhook,/\.eq\("details->>order_id",order.externalOrderId\)/);
 assert.match(webhook,/verifiedCheckoutTestContext/);
 assert.match(webhook,/selectAuthorizedPixelsForOrder/);
 assert.doesNotMatch(webhook,/TEST_PIXEL_ID/);
 assert.match(webhook,/sendPurchaseOnce/);
 const purchaseCapi=fs.readFileSync("src/lib/webhooks/purchase-capi.ts","utf8");
 assert.match(purchaseCapi,/px\.is_dedicated_test/);
});
