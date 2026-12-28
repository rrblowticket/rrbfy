import test from "node:test";
import assert from "node:assert/strict";
import { createMobileDemoSession, DEMO_DASHBOARD_ID, DEMO_ACCOUNT_RECORD_ID, isMobileDemoPreview } from "@/lib/homologacao/mobile-demo";
import type { MetaTableRow } from "@/lib/data/meta";

type Session = ReturnType<typeof createMobileDemoSession>;
const scope = (row:MetaTableRow) => ({dashboardId:DEMO_DASHBOARD_ID,accountRecordId:DEMO_ACCOUNT_RECORD_ID,accountId:row.externalAccountId!});
async function inspect(s:Session,row:MetaTableRow,type:"campaign"|"adset"|"ad"){
  const r=await s.request("/api/meta/manage?"+new URLSearchParams({...scope(row),action:"inspect",objectId:row.id,objectType:type}));
  assert.equal(r.status,200);
  return (await r.json()).inspection;
}
async function update(s:Session,row:MetaTableRow,type:"campaign"|"adset"|"ad",params:Record<string,unknown>){
  return s.request("/api/meta/manage",{method:"POST",body:JSON.stringify({...scope(row),objectId:row.id,objectType:type,confirm:true,...params})});
}
test("demo route is preview mobile only, never production",()=>{
  assert.equal(isMobileDemoPreview("preview","feat/rrbfy-mobile"),true);
  assert.equal(isMobileDemoPreview("production","feat/rrbfy-mobile"),false);
  assert.equal(isMobileDemoPreview("preview","main"),false);
  assert.equal(isMobileDemoPreview(undefined,undefined),false);
});
test("fixture exposes all levels and coherent CBO/ABO ownership",async()=>{
  const s=createMobileDemoSession(),rows=s.rows();
  assert.equal(rows.campaigns.length,3);
  assert.equal(rows.adsets.length,4);
  assert.equal(rows.ads.length,4);
  assert.equal(rows.accounts.length,1);
  const cbo=await inspect(s,rows.campaigns[0],"campaign");
  assert.equal(cbo.strategy,"CBO");assert.equal(cbo.editable,true);assert.equal(cbo.currentBudgetMajor,150);
  const abo=await inspect(s,rows.campaigns[1],"campaign");
  assert.equal(abo.strategy,"ABO");assert.equal(abo.editable,false);
  const cboChild=await inspect(s,rows.adsets[0],"adset");
  assert.equal(cboChild.strategy,"CBO");assert.equal(cboChild.editable,false);
  const aboChild=await inspect(s,rows.adsets[1],"adset");
  assert.equal(aboChild.strategy,"ABO");assert.equal(aboChild.currentBudgetMajor,50);assert.equal(aboChild.editable,true);
  const lifetime=await inspect(s,rows.adsets[2],"adset");
  assert.equal(lifetime.budgetPeriod,"lifetime");assert.equal(lifetime.currentBudgetMajor,200);
});
test("real management service confirms simulated CBO and ABO values with local readback",async()=>{
  const s=createMobileDemoSession();
  for(const [row,type,newValue] of [[s.rows().campaigns[0],"campaign",160],[s.rows().adsets[1],"adset",40],[s.rows().adsets[2],"adset",220]] as const){
    const i=await inspect(s,row,type);
    const r=await update(s,row,type,{action:"update_budget",expectedStrategy:i.strategy,expectedPeriod:i.budgetPeriod,expectedCurrency:i.currency,expectedPreviousBudgetMajor:i.currentBudgetMajor,newBudgetMajor:newValue});
    assert.equal(r.status,200);
    const body=await r.json();
    assert.equal(body.simulated,true);
    assert.equal(body.confirmedFromMeta,undefined);
    assert.equal(body.inspection.currentBudgetMajor,newValue);
  }
  assert.equal(s.rows().campaigns[0].budget,160);
  assert.equal(s.rows().adsets[1].budget,40);
  assert.equal(s.rows().adsets[2].budget,220);
  assert.equal(s.auditCount(),3);
});
test("wrong hierarchy, stale values and missing confirmation never change local budgets",async()=>{
  const s=createMobileDemoSession(),row=s.rows().adsets[0];
  const denied=await update(s,row,"adset",{action:"update_budget",expectedStrategy:"ABO",expectedPeriod:"daily",expectedCurrency:"BRL",expectedPreviousBudgetMajor:50,newBudgetMajor:100});
  assert.equal(denied.status,409);
  const campaign=s.rows().campaigns[0];
  const stale=await update(s,campaign,"campaign",{action:"update_budget",expectedStrategy:"CBO",expectedPeriod:"daily",expectedCurrency:"BRL",expectedPreviousBudgetMajor:90,newBudgetMajor:100});
  assert.equal(stale.status,409);
  const noConfirm=await update(s,campaign,"campaign",{action:"update_budget",confirm:false});
  assert.equal(noConfirm.status,400);
  assert.equal(s.rows().campaigns[0].budget,150);
});
test("simulated pause and reactivation update hierarchy without touching any other session",async()=>{
  const s=createMobileDemoSession(),other=createMobileDemoSession(),campaign=s.rows().campaigns[0];
  let r=await update(s,campaign,"campaign",{action:"update_status",status:"PAUSED"});
  assert.equal(r.status,200);
  assert.equal(s.rows().campaigns[0].status,"paused");
  assert.equal(s.rows().adsets[0].effectiveStatus,"CAMPAIGN_PAUSED");
  assert.equal(s.rows().ads[0].effectiveStatus,"CAMPAIGN_PAUSED");
  assert.equal(other.rows().campaigns[0].status,"active");
  r=await update(s,campaign,"campaign",{action:"update_status",status:"ACTIVE"});
  assert.equal(r.status,200);
  assert.equal(s.rows().ads[0].status,"active");
});
test("creative is an embedded fictitious image, not an external asset",async()=>{
  const s=createMobileDemoSession(),ad=s.rows().ads[0];
  const r=await s.request("/api/meta/manage?"+new URLSearchParams({...scope(ad),action:"creative",adId:ad.id}));
  assert.equal(r.status,200);
  const b=await r.json();
  assert.equal(b.creative.kind,"image");assert.match(b.creative.imageUrl,/^data:image\/webp;base64,/);
});
test("all external URLs and mismatched real dashboard/account are blocked",async()=>{
  const s=createMobileDemoSession(),row=s.rows().campaigns[0];
  const external=await s.request("https://graph.facebook.com/v21.0/123",{method:"POST"});
  assert.equal(external.status,403);
  const realId=await update(s,row,"campaign",{action:"update_status",status:"PAUSED",dashboardId:"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"});
  assert.equal(realId.status,404);
  const invalidAccount=await update(s,row,"campaign",{action:"update_status",status:"PAUSED",accountId:"12345678"});
  assert.equal(invalidAccount.status,404);
  assert.equal(s.rows().campaigns[0].status,"active");
  assert.equal(s.auditCount(),0);
});
