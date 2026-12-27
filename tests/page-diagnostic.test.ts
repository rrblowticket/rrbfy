import assert from "node:assert/strict";
import test from "node:test";
import { publicPageUrl, publicIpv4 } from "@/lib/tracking/public-page-fetch";
import { diagnosticUrl, diagnosePage, inspectHtml } from "@/lib/tracking/page-diagnostic";

const origin="https://rrbfyutm.vercel.app";
const pixel={id:"12345678-abcd-1234-abcd-123456789abc",pixel_id:"123456789",status:"active",delivery_method:"both",ic_enabled:true,ic_rule_type:"contains_text",ic_button_text:"QUERO APROVEITAR"};
const url=diagnosticUrl(new URL("https://loja.example.com/vendas")).href;
const scripts='<script async src="'+origin+'/api/utm-script.js"></script><script src="'+origin+'/api/pixel.js?id='+pixel.id+'"></script>';
const link='<a href="https://pay.hotmart.com/QEXAMPLE?off=abc&amp;src=legacy"><span>QUERO APROVEITAR</span></a>';
function check(html:string,finalUrl=url, overrides:Partial<typeof pixel>={}) {
  return Object.fromEntries(diagnosePage({html,finalUrl,redirects:[],pixel:{...pixel,...overrides},origins:[origin]}).findings.map(f=>[f.id,f]));
}
test("static fixture verifies first-party references and real V3 propagation without sending events",()=>{
  const r=check(scripts+link);
  for(const id of ["utm","links","sck","pixel","ic","redirect"])assert.equal(r[id].status,"pass",id);
  assert.equal(r.runtime.status,"unknown");
  assert.equal(r.other.status,"unknown");
  assert.equal(r.links.examples?.[0],"https://pay.hotmart.com/QEXAMPLE");
});
test("existing incompatible UTMs and tracking values are not falsely approved",()=>{
  const r=check(scripts+'<a href="https://pay.hotmart.com/QEXAMPLE?utm_source=OTHER&amp;sck=a%7Cb&amp;xcod=c%7Cd&amp;off=keep">Comprar</a>');
  assert.equal(r.links.status,"warning");
  assert.equal(r.sck.status,"warning");
});
test("wrong or duplicate first-party pixel references and third-party tags are warnings",()=>{
  const r=check(scripts+scripts+'<script src="https://connect.facebook.net/en_US/fbevents.js"></script><script src="'+origin+'/api/pixel.js?id=other"></script>'+link);
  assert.equal(r.utm.status,"warning");
  assert.equal(r.pixel.status,"warning");
  assert.equal(r.other.status,"warning");
  assert.equal(r.links.status,"unknown");
});
test("missing hydrated DOM and comments are inconclusive, not fake passes",()=>{
  const r=check('<!--'+scripts+'--><template>'+scripts+link+'</template><script type="application/json">'+JSON.stringify(scripts).replace(/</g,"\\u003c")+'</script><div id="root"></div>');
  assert.equal(r.utm.status,"unknown");
  assert.equal(r.pixel.status,"unknown");
  assert.equal(r.links.status,"unknown");
  assert.equal(r.ic.status,"unknown");
});
test("a redirect that strips test parameters is a warning",()=>{
  const r=check(scripts+link,"https://loja.example.com/vendas");
  assert.equal(r.redirect.status,"warning");
  assert.equal(r.links.status,"unknown");
});
test("server-only active pixel uses universal collector while disabled IC or inactive pixel warns",()=>{
  const srv=check(scripts+link,url,{delivery_method:"server"});
  assert.equal(srv.pixel.status,"pass");
  assert.match(srv.pixel.detail,/somente servidor/i);
  assert.equal(srv.ic.status,"pass");
  const off=check(scripts+link,url,{delivery_method:"server",ic_enabled:false});
  assert.equal(off.ic.status,"warning");
  const inactive=check(scripts+link,url,{status:"inactive"});
  assert.equal(inactive.pixel.status,"warning");
  assert.equal(inactive.ic.status,"warning");
});
test("deceptive checkout host is not treated as Hotmart",()=>{
  const r=check(scripts+'<a href="https://pay.hotmart.com.attacker.com/buy">Comprar</a>');
  assert.equal(r.links.status,"unknown");
});
test("parser handles > in quoted attributes, nested text, entities and inert comments",()=>{
  const snapshot=inspectHtml('<a aria-label="x > y" href="https://pay.hotmart.com/Q?off=1&amp;src=2"><span>QUERO</span> APROVEITAR</a><!-- <script src="bad"></script> -->');
  assert.equal(snapshot.controls[0].attrs.href,"https://pay.hotmart.com/Q?off=1&src=2");
  assert.equal(snapshot.controls[0].text,"QUERO APROVEITAR");
  assert.equal(snapshot.scripts.length,0);
});
test("untrusted URL and non-public destination protections",()=>{
  for(const bad of ["http://example.com","https://127.0.0.1","https://2130706433","https://[::1]","https://localhost","https://x.local","https://a.example.com:444","https://user:pass@a.example.com","file:///etc/passwd"])assert.throws(()=>publicPageUrl(bad),bad);
  for(const ip of ["127.0.0.1","10.0.0.1","169.254.169.254","172.16.2.1","192.168.0.1","100.64.1.1","192.0.2.1","198.51.100.1","203.0.113.1","224.0.0.1","168.63.129.16","::ffff:127.0.0.1"])assert.equal(publicIpv4(ip),false,ip);
  assert.equal(publicIpv4("8.8.8.8"),true);
});
