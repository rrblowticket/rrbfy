import { SUPPORTED_CHECKOUT_HOSTS } from "@/lib/tracking/domains";

const CHECKOUT_HOSTS_JSON = JSON.stringify(SUPPORTED_CHECKOUT_HOSTS);

/**
 * Universal RRBFY UTM & Checkout Propagation Script (served at `/api/utm-script.js`).
 *
 * Key guarantees (Etapa 5):
 * 1. Atomic last-touch campaign attribution: arriving with ANY campaign UTM or
 *    click ID replaces the entire stored `lastTouch` campaign set — never mixing
 *    stale `utm_content`/`utm_term`/`fbclid` from an older campaign.
 * 2. Preserves `firstTouch` separately with explicit origin scoping & 30-day TTL.
 * 3. Direct return visits without URL params reuse valid non-expired `lastTouch`,
 *    and never fabricate fake campaign attribution when none exists.
 * 4. Strict checkout destination allowlist (Hotmart, Kiwify, Cakto, Kirvano,
 *    Mercado Pago, Eduzz, Monetizze, Braip, Greenn, Lastlink + explicit opt-in).
 *    Never leaks UTMs/`sck`/`xcod` to arbitrary external links (WhatsApp, social,
 *    policy/refund/consumer pages).
 * 5. Preserves critical checkout params (`off`, `checkoutMode`, `coupon`, `bid`,
 *    `split`, etc.) and moves local placeholder `sck` values safely to `src`
 *    (with opaque attribution context token `rctx_...`).
 * 6. Hooks `window.open` for authorized checkout popups/new tabs and exposes
 *    `window.RRBFY.decorateUrl(url)`, `window.RRBFY.openCheckout(url, opts)` and
 *    `window.RRBFY.getAttribution()` for JS-driven downsell redirects.
 */
export const UTM_SCRIPT = `(function(){
  var CAMPAIGN_KEYS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term'];
  var CLICK_KEYS=['fbclid','gclid'];
  var ALL_KEYS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','fbclid','gclid','xcod','sck','src'];
  var STORAGE_V2='rrbfy_attribution_v2';
  var LEGACY_KEY='rrbfy_utms';
  var CTX_KEY='rrbfy_ctx_v3';
  var CTX_CAMP_KEY='rrbfy_ctx_camp_v3';
  var TTL_MS=30*24*60*60*1000;
  var CHECKOUT_HOSTS=${CHECKOUT_HOSTS_JSON};

  function warn(code){
    try{ if(typeof console!=='undefined'&&console.warn) console.warn('[RRBFY utm]',code); }catch(_e){}
  }

  function cloneObj(o){
    var out={};
    if(!o||typeof o!=='object') return out;
    Object.keys(o).forEach(function(k){ if(o[k]) out[k]=String(o[k]); });
    return out;
  }

  function isCheckoutHost(u){
    if(!u) return false;
    var proto=String(u.protocol||'').toLowerCase();
    if(proto!=='https:'&&proto!=='http:') return false;
    var host=String(u.hostname||'').toLowerCase();
    for(var i=0;i<CHECKOUT_HOSTS.length;i++){
      var h=CHECKOUT_HOSTS[i];
      if(host===h||host.slice(-(h.length+1))==='.'+h) return true;
    }
    if((host==='hotmart.com'||host==='www.hotmart.com')&&String(u.pathname||'').indexOf('/product')===0){
      return true;
    }
    return false;
  }

  function isPlaceholderTracking(val, explicitIncoming){
    if(!val) return true;
    if(explicitIncoming && val===explicitIncoming) return false;
    return val.indexOf('|')===-1 &&
      val.indexOf('hQwK21wXxR')===-1 &&
      !/^(?:fb|ig|meta)[-_]\\d{10,}$/i.test(val) &&
      !/utm_(?:source|campaign)=/i.test(val);
  }

  function hasExplicitTrackingValue(val){
    if(!val||typeof val!=='string') return false;
    var s=val.trim();
    if(!s) return false;
    return s.indexOf('|')!==-1 ||
      s.indexOf('hQwK21wXxR')!==-1 ||
      /^(?:fb|ig|meta)[-_]\\d{10,}$/i.test(s) ||
      /utm_(?:source|campaign)=/i.test(s);
  }

  function makeUuid(){
    try{
      if(typeof window!=='undefined'&&window.crypto&&typeof window.crypto.randomUUID==='function'){
        return window.crypto.randomUUID();
      }
    }catch(_e){}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){
      var r=Math.random()*16|0,v=c==='x'?r:(r&0x3|0x8);
      return v.toString(16);
    });
  }

  function readCookie(name){
    try{
      var raw=(typeof document!=='undefined'&&document.cookie)||'';
      var parts=raw.split(';');
      for(var i=0;i<parts.length;i++){
        var p=parts[i].trim();
        if(p.indexOf(name+'=')===0) return decodeURIComponent(p.slice(name.length+1));
      }
    }catch(_e){ warn('cookie_read_failed'); }
    return '';
  }

  function writeFbcFromClick(fbclid){
    if(!fbclid||!/^[a-z0-9_.-]{4,400}$/i.test(fbclid)) return;
    try{
      var existing=readCookie('_fbc');
      if(existing){
        var parts=existing.split('.');
        var existingClickId=parts.length>=4?parts.slice(3).join('.'):'';
        if(existingClickId===fbclid) return;
      }
      var val='fb.1.'+Date.now()+'.'+fbclid;
      var secure=(window.location&&window.location.protocol==='https:')?'; Secure':'';
      if(typeof document!=='undefined'){
        document.cookie='_fbc='+encodeURIComponent(val)+'; Path=/; Max-Age=7776000; SameSite=Lax'+secure;
      }
    }catch(_e){ warn('fbc_cookie_write_failed'); }
  }

  function computeCampaignSignature(searchParams){
    if(!searchParams) return '';
    var parts=[];
    ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','fbclid','gclid'].forEach(function(k){
      var v=searchParams.get(k);
      if(v&&v.trim()) parts.push(k+'='+v.trim());
    });
    return parts.join('&');
  }

  function isConsentAllowed(){
    if(window.__rrbfyConsentRequired) return window.__rrbfyConsent===true;
    return window.__rrbfyConsent!==false;
  }

  // Single unified context token shared between utm-script.js and ALL pixel.js instances
  // on the same page, independent of script load order (Etapa 1).
  function getUnifiedContextToken(searchParams){
    if(!isConsentAllowed()) return '';
    var tok='';
    try{
      var campSig=computeCampaignSignature(searchParams);
      if(window.__rrbfyCtx&&typeof window.__rrbfyCtx.token==='string'&&/^rctx_[a-f0-9]{16,32}$/i.test(window.__rrbfyCtx.token)){
        if(!campSig||window.__rrbfyCtx.campSig===campSig){
          return window.__rrbfyCtx.token;
        }
      }
      var prevCamp=typeof sessionStorage!=='undefined'?(sessionStorage.getItem(CTX_CAMP_KEY)||''):'';
      var shouldRotate=Boolean(campSig&&campSig!==prevCamp);
      if(!shouldRotate){
        if(typeof sessionStorage!=='undefined') tok=sessionStorage.getItem(CTX_KEY)||'';
        if(!tok&&typeof localStorage!=='undefined') tok=localStorage.getItem(CTX_KEY)||'';
      }
      if(shouldRotate||!/^rctx_[a-f0-9]{16,32}$/i.test(tok)){
        tok='rctx_'+makeUuid().replace(/-/g,'').slice(0,20).toLowerCase();
        try{ if(typeof sessionStorage!=='undefined'){ sessionStorage.setItem(CTX_KEY,tok); if(campSig) sessionStorage.setItem(CTX_CAMP_KEY,campSig); } }catch(_e){}
        try{ if(typeof localStorage!=='undefined') localStorage.setItem(CTX_KEY,tok); }catch(_e){}
      }
      window.__rrbfyCtx={token:tok,campSig:campSig||prevCamp};
    }catch(_e){ return ''; }
    return /^rctx_[a-f0-9]{16,32}$/i.test(tok)?tok:'';
  }

  function registerConsentListener(fn){
    window.__rrbfyConsentListeners=window.__rrbfyConsentListeners||[];
    window.__rrbfyConsentListeners.push(fn);
  }

  function installGlobalSetConsent(){
    window.RRBFY=window.RRBFY||{};
    if(!window.__rrbfySetConsentInstalled){
      window.__rrbfySetConsentInstalled=true;
      window.RRBFY.setConsent=function(granted){
        var g=Boolean(granted);
        window.__rrbfyConsent=g;
        var list=window.__rrbfyConsentListeners||[];
        for(var i=0;i<list.length;i++){
          try{ list[i](g); }catch(_e){ warn('consent_listener_failed'); }
        }
      };
    }
  }

  try{
    var consentGranted=isConsentAllowed();
    var now=Date.now();
    var origin=(window.location&&window.location.origin)||'';
    var params=new URLSearchParams((window.location&&window.location.search)||'');

    var incoming={};
    var hasIncomingCampaign=false;
    ALL_KEYS.forEach(function(k){
      var v=params.get(k);
      if(v&&v.trim()){
        incoming[k]=v.trim();
        if(CAMPAIGN_KEYS.indexOf(k)!==-1||CLICK_KEYS.indexOf(k)!==-1){
          hasIncomingCampaign=true;
        }
      }
    });

    var state={ firstTouch:null, lastTouch:null, updatedAt:now, expiresAt:now+TTL_MS, origin:origin };
    var saved={};
    var ctxToken='';

    function hydrateFromConsent(){
      consentGranted=isConsentAllowed();
      if(!consentGranted){
        saved={};
        ctxToken='';
        return;
      }
      if(incoming.fbclid) writeFbcFromClick(incoming.fbclid);

      var loaded=null;
      try{
        var rawV2=localStorage.getItem(STORAGE_V2);
        if(rawV2){
          var parsed=JSON.parse(rawV2);
          if(parsed&&typeof parsed==='object'&&parsed.expiresAt>Date.now()&&(!parsed.origin||parsed.origin===origin)){
            loaded=parsed;
          }
        }
      }catch(_e){ warn('storage_read_failed'); }

      state=loaded||{ firstTouch:null, lastTouch:null, updatedAt:Date.now(), expiresAt:Date.now()+TTL_MS, origin:origin };

      if(hasIncomingCampaign){
        var fresh=cloneObj(incoming);
        state.lastTouch=fresh;
        if(!state.firstTouch) state.firstTouch=cloneObj(fresh);
        state.updatedAt=Date.now();
        state.expiresAt=state.updatedAt+TTL_MS;
        state.origin=origin;
        try{
          localStorage.setItem(STORAGE_V2,JSON.stringify(state));
          localStorage.setItem(LEGACY_KEY,JSON.stringify(fresh));
        }catch(_e){ warn('storage_write_failed'); }
      }else if(Object.keys(incoming).length>0&&state.lastTouch){
        ['sck','xcod','src'].forEach(function(k){
          if(incoming[k]) state.lastTouch[k]=incoming[k];
        });
        state.updatedAt=Date.now();
        state.expiresAt=state.updatedAt+TTL_MS;
        try{
          localStorage.setItem(STORAGE_V2,JSON.stringify(state));
          localStorage.setItem(LEGACY_KEY,JSON.stringify(state.lastTouch));
        }catch(_e){ warn('storage_write_failed'); }
      }

      saved=cloneObj(state.lastTouch||{});
      ctxToken=getUnifiedContextToken(params);
    }

    hydrateFromConsent();

    function shouldPropagateToUrl(u, forceOptIn){
      if(!u) return false;
      if(isCheckoutHost(u)) return true;
      if(forceOptIn) return true;
      return false;
    }

    var originalHrefMap=typeof WeakMap!=='undefined'?new WeakMap():null;

    function stripRrbfyParams(href){
      if(!href) return href;
      var s=String(href).trim();
      if(!s||s.charAt(0)==='#'||s.indexOf('javascript:')===0||s.indexOf('mailto:')===0||s.indexOf('tel:')===0) return href;
      try{
        var base=origin||(window.location&&window.location.href)||'';
        var u=new URL(s,base);
        u.searchParams.delete('rrbfy_ctx');
        ['fbclid','gclid','utm_source','utm_medium','utm_campaign','utm_content','utm_term'].forEach(function(k){
          u.searchParams.delete(k);
        });
        var curSrc=u.searchParams.get('src')||'';
        if(/^rctx_[a-f0-9]{16,32}$/i.test(curSrc)){
          u.searchParams.delete('src');
        }
        return u.toString();
      }catch(_e){
        return href;
      }
    }

    function decorateUrl(href, opts){
      if(!href) return href;
      if(!isConsentAllowed()) return stripRrbfyParams(href);
      var s=String(href).trim();
      if(!s||s.charAt(0)==='#'||s.indexOf('javascript:')===0||s.indexOf('mailto:')===0||s.indexOf('tel:')===0) return href;
      try{
        var base=origin||(window.location&&window.location.href)||'';
        var u=new URL(s,base);
        var forceOptIn=Boolean(opts&&opts.force);
        if(!shouldPropagateToUrl(u,forceOptIn)) return href;

        var activeCtx=getUnifiedContextToken(params)||ctxToken;
        var keysToApply=Object.keys(saved);
        var hasUtm=Boolean(saved.utm_source||saved.utm_campaign||saved.utm_medium||saved.utm_content||saved.utm_term);
        var sckVal=hasUtm?[saved.utm_source||'',saved.utm_campaign||'',saved.utm_medium||'',saved.utm_content||'',saved.utm_term||''].join('|'):'';

        // Apply active last-touch attribution params without overwriting critical checkout offer params.
        var protectedKeys={off:1,checkoutMode:1,coupon:1,cupom:1,bid:1,split:1,aff:1,recurrency:1};
        keysToApply.forEach(function(k){
          if(protectedKeys[k]) return;
          if(k==='sck'||k==='xcod') return;
          if(k==='src') return;
          if(!u.searchParams.has(k)&&saved[k]) u.searchParams.set(k,saved[k]);
        });

        // Handle sck & xcod cleanly: ALWAYS preserve explicit valid incoming XCOD/SCK verbatim!
        var curSck=u.searchParams.get('sck')||'';
        var curXcod=u.searchParams.get('xcod')||'';
        var curSrc=u.searchParams.get('src')||'';
        var explicitSavedSck=hasExplicitTrackingValue(saved.sck)?saved.sck:'';
        var explicitSavedXcod=hasExplicitTrackingValue(saved.xcod)?saved.xcod:'';

        if(isPlaceholderTracking(curSck,explicitSavedSck)){
          if(explicitSavedSck){
            if(curSck&&!curSrc) curSrc=curSck;
            u.searchParams.set('sck',explicitSavedSck);
          }else if(hasUtm){
            if(curSck&&!curSrc) curSrc=curSck;
            u.searchParams.set('sck',sckVal);
          }else if(saved.sck&&!curSck){
            u.searchParams.set('sck',saved.sck);
          }
        }

        if(isPlaceholderTracking(curXcod,explicitSavedXcod)){
          if(explicitSavedXcod){
            u.searchParams.set('xcod',explicitSavedXcod);
          }else if(hasUtm){
            u.searchParams.set('xcod',sckVal);
          }else if(saved.xcod&&!curXcod){
            u.searchParams.set('xcod',saved.xcod);
          }
        }

        // Preserve original src / local placeholder verbatim (never mutate an existing src value!)
        if(saved.src&&!curSrc) curSrc=saved.src;
        if(curSrc){
          u.searchParams.set('src',curSrc);
        }else if(activeCtx){
          u.searchParams.set('src',activeCtx);
        }
        if(activeCtx && !u.searchParams.has('rrbfy_ctx')){
          u.searchParams.set('rrbfy_ctx',activeCtx);
        }

        return u.toString();
      }catch(_e){
        warn('decorate_url_failed');
        return href;
      }
    }

    registerConsentListener(function(granted){
      if(!granted){
        window.__rrbfyCtx=null;
      }
      hydrateFromConsent();
      applyLinks();
    });
    installGlobalSetConsent();

    function applyLinks(){
      var links=document.querySelectorAll('a[href]');
      for(var i=0;i<links.length;i++){
        var a=links[i];
        var curHref=a.getAttribute('href');
        if(!curHref) continue;
        if(originalHrefMap&&!originalHrefMap.has(a)){
          originalHrefMap.set(a,curHref);
        }
        if(!isConsentAllowed()){
          // Restore exact original href if RRBFY previously decorated it; otherwise strip RRBFY-only params.
          var restored=originalHrefMap&&originalHrefMap.has(a)?originalHrefMap.get(a):stripRrbfyParams(curHref);
          if(restored&&restored!==curHref) a.setAttribute('href',restored);
          continue;
        }
        var optIn=Boolean(a.getAttribute&&a.getAttribute('data-rrbfy-utm')==='true');
        var next=decorateUrl(curHref,{force:optIn});
        if(next&&next!==curHref) a.setAttribute('href',next);
      }
    }

    // Public documented API for JS redirects (e.g., downsell buttons calling location.assign)
    window.RRBFY=window.RRBFY||{};
    window.RRBFY.decorateUrl=function(url,opts){ return decorateUrl(url,opts); };
    window.RRBFY.openCheckout=function(url,opts){
      var target=decorateUrl(url,{force:true});
      try{
        if(window.RRBFY&&typeof window.RRBFY.track==='function'){
          window.RRBFY.track('InitiateCheckout',{key:'open:'+target});
        }
      }catch(_e){}
      if(opts&&opts.newTab&&typeof window.open==='function'){
        return window.open(target,'_blank','noopener');
      }
      if(window.location&&typeof window.location.assign==='function'){
        window.location.assign(target);
      }else if(window.location){
        window.location.href=target;
      }
      return null;
    };
    window.RRBFY.getAttribution=function(){
      return {
        firstTouch:cloneObj(state.firstTouch||{}),
        lastTouch:cloneObj(state.lastTouch||{}),
        expiresAt:state.expiresAt,
        contextToken:ctxToken||null
      };
    };

    // Safely decorate checkout URLs opened in new tabs via window.open
    if(typeof window.open==='function'&&!window.__rrbfyOpenPatched){
      window.__rrbfyOpenPatched=true;
      var origOpen=window.open;
      window.open=function(targetUrl){
        var args=Array.prototype.slice.call(arguments);
        if(typeof targetUrl==='string'){
          args[0]=decorateUrl(targetUrl);
        }
        return origOpen.apply(window,args);
      };
    }

    if(document.readyState==='loading'){
      document.addEventListener('DOMContentLoaded',applyLinks);
    }else{
      applyLinks();
    }

    // Support SPAs and inline scripts that rewrite href after load (runs safely without looping)
    if(typeof MutationObserver!=='undefined'&&document.documentElement){
      var obs=new MutationObserver(function(){ applyLinks(); });
      obs.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
    }

    function onInteract(ev){
      var a=ev.target&&ev.target.closest?ev.target.closest('a[href]'):null;
      if(a){
        var curHref=a.getAttribute('href');
        var optIn=Boolean(a.getAttribute&&a.getAttribute('data-rrbfy-utm')==='true');
        var next=decorateUrl(curHref,{force:optIn});
        if(next&&next!==curHref) a.setAttribute('href',next);
      }
    }
    document.addEventListener('pointerdown',onInteract,true);
    document.addEventListener('mousedown',onInteract,true);
    document.addEventListener('click',onInteract,true);
  }catch(_err){
    warn('init_failed');
  }
})();`;
