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

    var hasUtm=Boolean(saved.utm_source||saved.utm_campaign||saved.utm_medium||saved.utm_content||saved.utm_term);
    var sckVal=[saved.utm_source||'',saved.utm_campaign||'',saved.utm_medium||'',saved.utm_content||'',saved.utm_term||''].join('|');

    function isPlaceholderTracking(val, explicitIncoming){
      if(!val)return true;
      if(explicitIncoming && val===explicitIncoming)return false;
      return val.indexOf('|')===-1 && !/^(?:fb|ig|meta)[-_]\\d{10,}$/i.test(val) && !/utm_(?:source|campaign)=/i.test(val);
    }

    function decorateUrl(href){
      if(!href||href.charAt(0)==='#'||href.indexOf('javascript:')===0||href.indexOf('mailto:')===0||href.indexOf('tel:')===0)return href;
      try{
        var u=new URL(href,window.location.origin);
        if(u.origin===window.location.origin && u.pathname===window.location.pathname && !u.search) return href;
        keysToApply.forEach(function(k){
          if(!u.searchParams.has(k)&&saved[k])u.searchParams.set(k,saved[k]);
        });
        if(hasUtm){
          var curSck=u.searchParams.get('sck')||'';
          if(isPlaceholderTracking(curSck,saved.sck)){
            if(curSck && !u.searchParams.has('src')) u.searchParams.set('src',curSck);
            u.searchParams.set('sck',sckVal);
          }
          var curXcod=u.searchParams.get('xcod')||'';
          if(isPlaceholderTracking(curXcod,saved.xcod)){
            u.searchParams.set('xcod',sckVal);
          }
        }
        return u.toString();
      }catch(e){return href;}
    }

    function applyLinks(){
      var links=document.querySelectorAll('a[href]');
      for(var i=0;i<links.length;i++){
        var a=links[i];
        var curHref=a.getAttribute('href');
        var next=decorateUrl(curHref);
        if(next && next!==curHref) a.setAttribute('href',next);
      }
    }

    if(document.readyState==='loading'){
      document.addEventListener('DOMContentLoaded',applyLinks);
    }else{
      applyLinks();
    }

    // Support React / Vite / Next.js SPAs and inline scripts that rewrite href after load
    if(typeof MutationObserver!=='undefined' && document.documentElement){
      var obs=new MutationObserver(function(){ applyLinks(); });
      obs.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
    }

    function onInteract(ev){
      var a=ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if(a){
        var curHref=a.getAttribute('href');
        var next=decorateUrl(curHref);
        if(next && next!==curHref) a.setAttribute('href',next);
      }
    }
    document.addEventListener('pointerdown',onInteract,true);
    document.addEventListener('mousedown',onInteract,true);
    document.addEventListener('click',onInteract,true);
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
