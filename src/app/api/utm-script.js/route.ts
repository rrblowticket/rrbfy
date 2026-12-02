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
    function applyLinks(){
      var links=document.querySelectorAll('a[href]');
      for(var i=0;i<links.length;i++){
        var a=links[i];
        var href=a.getAttribute('href');
        if(!href||href.charAt(0)==='#'||href.indexOf('javascript:')===0)continue;
        try{
          var u=new URL(href,window.location.origin);
          keysToApply.forEach(function(k){
            if(!u.searchParams.has(k)&&saved[k])u.searchParams.set(k,saved[k]);
          });
          if(!u.searchParams.has('sck')&&saved.utm_source){
            u.searchParams.set('sck',[saved.utm_source||'',saved.utm_campaign||'',saved.utm_medium||'',saved.utm_content||''].join('|'));
          }
          a.setAttribute('href',u.toString());
        }catch(e){}
      }
    }
    if(document.readyState==='loading'){
      document.addEventListener('DOMContentLoaded',applyLinks);
    }else{
      applyLinks();
    }
  }catch(e){}
})();`;

export function GET() {
  return new NextResponse(SCRIPT, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
