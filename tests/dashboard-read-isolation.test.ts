import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
const read=(p:string)=>fs.readFileSync(p,"utf8");
test("events and orders scope queries before limit and never fall back to all dashboards",()=>{
  for(const path of ["src/app/(dashboard)/eventos/page.tsx","src/app/(dashboard)/pedidos/page.tsx","src/lib/data/resumo.ts"]){
    const src=read(path);
    assert.match(src,/\.eq\("dashboard_id", activeDashboardId!?\)/,path);
    assert.doesNotMatch(src,/repairHotmartOrdersForUser|purgeSyntheticSmokeTestOrders/,path);
  }
});
test("viewing tests and refreshing Meta do not import Hotmart history",()=>{
  for(const path of ["src/app/api/tests/route.ts","src/app/api/meta/sync/route.ts"]){
    assert.doesNotMatch(read(path),/syncHotmartSalesForUser|repairHotmartOrdersForUser/,path);
  }
  const tests=read("src/app/api/tests/route.ts");
  assert.match(tests,/\.eq\("details->>dashboard_id", dashboardId\)/);
  assert.match(tests,/\.eq\("dashboard_id", dashboardId\)/);
});
test("manual history updates only previously assigned orders and does not upsert",()=>{
  const src=read("src/lib/webhooks/hotmart-sync.ts");
  const body=src.slice(src.indexOf("export async function syncHotmartSalesForUser"),src.indexOf("export async function probeHotmartIntegrationHealth"));
  assert.match(body,/if \(!existing \|\| existing\.dashboard_id !== dashboardId\) continue/);
  assert.match(body,/\.update\(baseRow\)[\s\S]*?\.eq\("dashboard_id", dashboardId\)/);
  assert.doesNotMatch(body,/\.upsert\(|resolveOrderDashboardId|repairHotmartOrdersForUser/);
});

test("integration reads require the selected dashboard and manual refresh passes it explicitly",()=>{
  const src=read("src/app/api/integrations/route.ts").split("export async function POST")[0];
  assert.match(src,/resolveActiveDashboard\(supabase, requestedId\)/);
  for(const q of ["accQuery","whQuery","pxQuery"]) assert.ok(src.includes(q+'.eq("dashboard_id", dashboardId)'));
  assert.doesNotMatch(src,/sharedHotmartQuery/);
  assert.match(read("src/components/integracoes/integrations-wizard.tsx"),/JSON\.stringify\(\{ dashboardId: current\?\.id/);
});
