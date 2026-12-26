import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {buildWebTestScript,parseWebTest,sendWebTest,validTestConfig,TEST_URL,TEST_PIXEL_ID} from "../src/lib/meta/web-event-test";

const eventId="rrbfy_web_12345678-1234-4abc-8abc-123456789abc";
const base={eventName:"PageView",eventId,sourceUrl:TEST_URL};
test("rejects wrong URL, sensitive/custom events and invalid IDs",()=>{
  assert.ok(parseWebTest(base));
  for(const data of [{...base,sourceUrl:"https://livro.iabfapegma.com.br/"},{...base,eventName:"Purchase"},{...base,eventId:"bad"},{...base,sourceUrl:TEST_URL+"&email=x"}]) assert.equal(parseWebTest(data),null);
  assert.equal(validTestConfig({platform:"meta",status:"active",pixel_id:TEST_PIXEL_ID,delivery_method:"both",test_event_code:"TEST123"}),true);
  assert.equal(validTestConfig({platform:"meta",status:"active",pixel_id:"123456789",delivery_method:"both",test_event_code:"TEST123"}),false);
});
test("CAPI only sends test event, truthful source and same ID",async()=>{
  let n=0;
  const result=await sendWebTest({eventName:"PageView",eventId,token:"private-token",code:"TEST123",ip:"192.0.2.3",userAgent:"Test Browser"},async(url,init)=>{
    n++;assert.match(String(url),new RegExp(TEST_PIXEL_ID));
    const p=JSON.parse(String(init?.body));
    assert.equal(p.test_event_code,"TEST123");assert.equal(p.data[0].event_id,eventId);
    assert.equal(p.data[0].event_source_url,TEST_URL);
    assert.deepEqual(Object.keys(p.data[0].user_data).sort(),["client_ip_address","client_user_agent"]);
    assert.equal(p.data[0].custom_data,undefined);
    return new Response(JSON.stringify({events_received:1}),{status:200});
  });
  assert.equal(n,1);assert.equal(result.status,"accepted");
});
test("no send without test code or actual client IP",async()=>{
  for(const [code,ip] of [["","192.0.2.3"],["TEST123",""]]){
    const r=await sendWebTest({eventName:"PageView",eventId,token:"private-token",code,ip,userAgent:"Test Browser"},async()=>{throw Error("must not send")});
    assert.equal(r.status,"invalid_configuration");
  }
});
function browser(mode:"browser"|"server"|"both",url=TEST_URL){
  type ClickEvent = { isTrusted: boolean; target: { closest: () => { innerText: string } } };
  const calls:unknown[][]=[], posts:Record<string,unknown>[]=[], listeners:Record<string,(e:ClickEvent)=>void>={};
  let seq=0;
  const window={crypto:{randomUUID:()=>`12345678-1234-4abc-8abc-123456789ab${++seq}`},fbq:(...args:unknown[])=>calls.push(args)};
  const sandbox={window,location:{href:url},document:{addEventListener:(name:string,fn:(e:ClickEvent)=>void)=>listeners[name]=fn},
    console:{info(){},warn(){}},fetch:async(_url:string,options:RequestInit)=>{posts.push(JSON.parse(String(options.body)) as Record<string,unknown>);return {json:async()=>({status:"accepted"})}}};
  const script=buildWebTestScript(mode,true,"contains_text",["testar clique"],"https://rrbfyutm.vercel.app/api/pixel.js");
  vm.runInNewContext(script,sandbox);
  const click=(trusted:boolean,txt:string)=>listeners.click?.({isTrusted:trusted,target:{closest:()=>({innerText:txt})}});
  return {calls,posts,click,rerun:()=>vm.runInNewContext(script,sandbox)};
}
test("both uses identical IDs, clicks only once and ignores duplicate script/untrusted click",()=>{
  const b=browser("both");
  b.rerun();b.click(false,"Testar clique");b.click(true,"other");b.click(true,"Testar clique");b.click(true,"Testar clique");
  const tracks=b.calls.filter(v=>v[0]==="trackSingle");
  assert.equal(tracks.length,2);assert.equal(b.posts.length,2);
  for(let i=0;i<2;i++){assert.equal((tracks[i][4] as { eventID?: string }).eventID,b.posts[i].eventId);assert.equal(tracks[i][2],b.posts[i].eventName);}
});
test("modes are isolated and no events outside explicit test page",()=>{
  const b=browser("browser");assert.equal(b.posts.length,0);assert.equal(b.calls.length,2);
  const s=browser("server");assert.equal(s.calls.length,0);assert.equal(s.posts.length,1);
  const x=browser("both","https://rrbfy-teste-pixel2.vercel.app/");assert.equal(x.calls.length,0);assert.equal(x.posts.length,0);
});
