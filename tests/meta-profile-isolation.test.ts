import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {resolveScopedMetaAccounts,filterRowsForDashboard} from "../src/lib/meta/portfolio-helpers";
test("even a forged account filter cannot select an untracked account",()=>{
  const accounts=[{id:"a",businessId:"bm",selected:true},{id:"b",businessId:"bm",selected:false}];
  assert.deepEqual(resolveScopedMetaAccounts(accounts,"bm","b"),[]);
  assert.deepEqual(resolveScopedMetaAccounts(accounts,"bm","all"),[accounts[0]]);
  assert.deepEqual(resolveScopedMetaAccounts(accounts.map(a=>({...a,selected:true})),"all","all"),[]);
  assert.deepEqual(filterRowsForDashboard([{dashboard_id:"a"},{dashboard_id:null}],null,true),[]);
});
test("OAuth state is random, scoped and consumed before exchanging code",()=>{
  const url=fs.readFileSync("src/app/api/meta/oauth/url/route.ts","utf8");
  const callback=fs.readFileSync("src/app/api/meta/oauth/callback/route.ts","utf8");
  const helper=fs.readFileSync("src/lib/meta/profile-connection.ts","utf8");
  assert.match(helper,/randomBytes\(32\)/);
  assert.match(url,/state_hash:hashOAuthState\(state\)/);
  assert.match(callback,/\.delete\(\)[\s\S]*?\.eq\("state_hash",hashOAuthState\(stateRaw\)\)/);
  assert.ok(callback.indexOf(".delete()")<callback.indexOf("oauth/access_token"));
  assert.doesNotMatch(callback,/Buffer\.from\(stateRaw/);
});
