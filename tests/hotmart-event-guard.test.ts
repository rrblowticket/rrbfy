import assert from "node:assert/strict";
import test from "node:test";
import { normalizePayload, shouldDispatchMetaPurchase } from "@/lib/webhooks/normalize";

const data = {
  product: { id: 42, name: "Neutral example product" },
  purchase: { transaction: "HP9876543210", status: "APPROVED", price: { value: 71.5 } },
};

test("logistics with APPROVED is not a purchase, even without product name", () => {
  assert.equal(normalizePayload("hotmart", { event:"ORDER_FULFILLMENT", data:{ purchase:data.purchase,line_items:[] } }), null);
  assert.equal(normalizePayload("hotmart", { event:"ORDER_FULFILLMENT", data }), null);
});
test("unrecognized events cannot create orders even if they contain an approved purchase", () => {
  for (const event of ["CLUB_FIRST_ACCESS","CLUB_MODULE_COMPLETED","SWITCH_PLAN","UPDATE_SUBSCRIPTION_CHARGE_DATE","SUBSCRIPTION_CANCELLATION","PURCHASE_OUT_OF_SHOPPING_CART","UNKNOWN","APPROVED",""]) {
    assert.equal(normalizePayload("hotmart",{event,data}),null,event);
  }
});
test("valid approval preserves transaction, product and value", () => {
  const order = normalizePayload("hotmart",{event:"PURCHASE_APPROVED",data});
  assert.equal(order?.status,"approved");
  assert.equal(order?.externalOrderId,data.purchase.transaction);
  assert.equal(order?.grossAmount,71.5);
});
test("test and malformed purchases are rejected", () => {
  assert.equal(normalizePayload("hotmart",{event:"PURCHASE_APPROVED",test:true,data}),null);
  assert.equal(normalizePayload("hotmart",{event:"PURCHASE_APPROVED",data:{...data,product:{id:0,name:"Produto test postback2"}}}),null);
  assert.equal(normalizePayload("hotmart",{event:"PURCHASE_APPROVED",data:{purchase:data.purchase}}),null);
  assert.equal(normalizePayload("hotmart",{event:"PURCHASE_APPROVED",data:{...data,purchase:{status:"APPROVED"}}}),null);
});
test("history normalization explicitly retains API status compatibility", () => {
  assert.equal(normalizePayload("hotmart",{event:"APPROVED",data},"history")?.status,"approved");
});
test("pending, canceled, refund and chargeback stay nonapproved", () => {
  for (const [event,status,expected] of [["PURCHASE_BILLET_PRINTED","WAITING_PAYMENT","pending"],["PURCHASE_CANCELED","CANCELLED","refused"],["PURCHASE_REFUNDED","REFUNDED","refunded"],["PURCHASE_CHARGEBACK","CHARGEBACK","chargeback"]]) {
    assert.equal(normalizePayload("hotmart",{event,data:{...data,purchase:{...data.purchase,status}}})?.status,expected);
  }
});

test("only approved Hotmart payment notification may send Purchase", () => {
  assert.equal(shouldDispatchMetaPurchase("hotmart",{status:"approved",eventType:"PURCHASE_APPROVED"}),true);
  for (const eventType of ["PURCHASE_COMPLETE","ORDER_FULFILLMENT","PURCHASE_BILLET_PRINTED","PURCHASE_CANCELED"]) {
    assert.equal(shouldDispatchMetaPurchase("hotmart",{status:"approved",eventType}),false);
  }
  assert.equal(shouldDispatchMetaPurchase("hotmart",{status:"pending",eventType:"PURCHASE_APPROVED"}),false);
});

test("Hotmart refund requests / disputes are separate from final outcomes", () => {
  for (const [event,status,expected] of [
    ["PURCHASE_PROTEST","DISPUTE","disputed"],
    ["PURCHASE_PROTEST","APPROVED","disputed"],
    ["PURCHASE_REFUNDED","DISPUTE","refunded"],
    ["PURCHASE_CHARGEBACK","DISPUTE","chargeback"],
  ]) {
    const order = normalizePayload("hotmart",{event,data:{...data,purchase:{...data.purchase,status}}});
    assert.equal(order?.status,expected,event);
    assert.equal(shouldDispatchMetaPurchase("hotmart",order!),false,event);
  }
  assert.equal(normalizePayload("hotmart",{event:"DISPUTE",data:{...data,purchase:{...data.purchase,status:"DISPUTE"}}},"history")?.status,"disputed");
});
