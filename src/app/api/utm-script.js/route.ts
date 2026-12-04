import { NextResponse } from "next/server";

const SCRIPT = `(function(){
  var KEYS=['utm_source','utm_campaign','utm_medium','utm_content','utm_term','xcod','sck','src','fbclid'];
  var STORAGE_KEY='rrbfy_utms';
  try{
    var params=new URLSearchParams(window.location.search);
    var saved={};
    try{saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}')||{};}catch(e){}
    var changed=false;
    KEYS.forEach(function(k){
      var v=params.get(k);
      if(v){saved[k]=v;changed=true;}
    });
    if(changed){
      try{localStorage.setItem(STORAGE_KEY,JSON.stringify(saved));}catch(e){}
    }
    var keysToApply=Object.keys(saved);
    if(!keysToApply.length)return;

    function decorateUrl(href){
      if(!href||href.charAt(0)==='#'||href.indexOf('javascript:')===0||href.indexOf('mailto:')===0||href.indexOf('tel:')===0)return href;
      try{
        var u=new URL(href,window.location.origin);
        if(u.origin===window.location.origin && u.pathname===window.location.pathname && !u.search) return href;
        keysToApply.forEach(function(k){
          if(!u.searchParams.has(k)&&saved[k])u.searchParams.set(k,saved[k]);
        });
        var sckVal=[saved.utm_source||'',saved.utm_campaign||'',saved.utm_medium||'',saved.utm_content||'',saved.utm_term||''].join('|');
        if(!u.searchParams.has('sck')&&saved.utm_source) u.searchParams.set('sck',sckVal);
        if(!u.searchParams.has('xcod')&&saved.utm_source) u.searchParams.set('xcod',sckVal);
        return u.toString();
      }catch(e){return href;}
    }

    function applyLinks(){
      var links=document.querySelectorAll('a[href]');
      for(var i=0;i<links.length;i++){
        var a=links[i];
        var next=decorateUrl(a.getAttribute('href'));
        if(next && next!==a.getAttribute('href')) a.setAttribute('href',next);
      }
    }

    if(document.readyState==='loading'){
      document.addEventListener('DOMContentLoaded',applyLinks);
    }else{
      applyLinks();
    }

    // Support React / Vite / Next.js SPAs that render links after load
    if(typeof MutationObserver!=='undefined' && document.documentElement){
      var obs=new MutationObserver(function(){ applyLinks(); });
      obs.observe(document.documentElement,{childList:true,subtree:true});
    }

    document.addEventListener('click',function(ev){
      var a=ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if(a){
        var next=decorateUrl(a.getAttribute('href'));
        if(next && next!==a.getAttribute('href')) a.setAttribute('href',next);
      }
    },true);
  }catch(e){}
})();`;

export function GET() {
  return new NextResponse(SCRIPT, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
