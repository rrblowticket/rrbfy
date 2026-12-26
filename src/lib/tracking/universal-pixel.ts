import { isIP } from "node:net";
import { SUPPORTED_CHECKOUT_HOSTS, sanitizeEventSourceUrl } from "@/lib/tracking/domains";
import { postMetaCapiEvents, type MetaCapiClassification } from "@/lib/tracking/meta-capi-client";

export type DeliveryMode = "browser" | "server" | "both";
export type AllowedWebEvent = "PageView" | "InitiateCheckout" | "Lead" | "AddToCart";
export type WebPayloadEvent = AllowedWebEvent | "BrowserTelemetry" | "ScriptLoaded";

export const ALLOWED_WEB_EVENTS: readonly AllowedWebEvent[] = [
  "PageView",
  "InitiateCheckout",
  "Lead",
  "AddToCart",
];

export type PixelCredentialEntry = {
  pixel_id: string;
  access_token?: string | null;
  label?: string | null;
};

export type ResolvedPixelDestination = {
  pixelId: string;
  accessToken: string | null;
  credentialSource: "per_pixel" | "shared" | "missing";
};

export type UniversalPixelConfig = {
  id: string;
  pixel_id: string;
  access_token?: string | null;
  pixel_credentials?: unknown;
  status: string;
  delivery_method: string;
  allowed_domains?: string[] | null;
  ic_enabled?: boolean | null;
  ic_rule_type?: string | null;
  ic_button_text?: string | null;
  lead_enabled?: boolean | null;
  lead_rule_type?: string | null;
  lead_rule_value?: string | null;
  atc_enabled?: boolean | null;
  atc_rule_type?: string | null;
  atc_rule_value?: string | null;
  is_dedicated_test?: boolean | null;
  test_event_code?: string | null;
};

export type ParsedWebEventPayload = {
  eventName: WebPayloadEvent;
  reportedEventName?: AllowedWebEvent;
  pixelId?: string;
  eventId: string;
  sourceUrl: string;
  sanitizedSourceUrl: URL;
  fbp: string | null;
  fbc: string | null;
  contextToken: string | null;
  installToken: string | null;
  testSession: string | null;
};

export type WebDispatchDestinationResult = {
  pixelId: string;
  status:
    | "accepted"
    | "auth_rejected"
    | "validation_error"
    | "rate_limited"
    | "unavailable"
    | "duplicate"
    | "missing_credential";
  httpStatus?: number;
  eventsReceived?: number;
  metaErrorCode?: number;
  metaErrorSubcode?: number;
  fbtraceId?: string;
};

const PIXEL_ID_RE = /^\d{5,32}$/;
const EVENT_ID_RE = /^rrbfy_(?:web_)?[a-z0-9_-]{8,80}$/i;
const FBP_RE = /^fb\.\d+\.\d+\.[a-z0-9_.-]{4,128}$/i;
const FBC_RE = /^fb\.\d+\.\d+\.[a-z0-9_.-]{4,512}$/i;
const CTX_TOKEN_RE = /^rctx_[a-f0-9]{16,32}$/i;
const TEST_CODE_RE = /^TEST[A-Z0-9]{1,64}$/i;

export function isValidDeliveryMode(value: unknown): value is DeliveryMode {
  return value === "browser" || value === "server" || value === "both";
}

export function validateFbp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return FBP_RE.test(trimmed) ? trimmed : null;
}

export function validateFbc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return FBC_RE.test(trimmed) ? trimmed : null;
}

export function validateContextToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return CTX_TOKEN_RE.test(trimmed) ? trimmed : null;
}

export function parsePixelIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const id = part.trim();
    if (!id) continue;
    if (PIXEL_ID_RE.test(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Resolves explicit destinations and credentials for a pixel config.
 * Supports per-pixel credentials in `pixel_credentials` so multiple pixels
 * never silently assume an unrelated token works for every dataset.
 *
 * Hardening (Correction 5):
 * For multi-pixel configs (`ids.length > 1`), the shared `access_token` is ONLY
 * applied to destinations that were explicitly validated (`validated_pixel_ids`).
 * Unvalidated extra destinations return `credentialSource: "missing"`.
 */
export function resolvePixelDestinations(config: {
  pixel_id: string;
  access_token?: string | null;
  pixel_credentials?: unknown;
  validated_pixel_ids?: string[] | null;
}): ResolvedPixelDestination[] {
  const ids = parsePixelIds(config.pixel_id);
  const sharedToken =
    typeof config.access_token === "string" && config.access_token.trim()
      ? config.access_token.trim()
      : null;

  const validatedSet = new Set(
    Array.isArray(config.validated_pixel_ids)
      ? config.validated_pixel_ids.map((v) => String(v).trim()).filter((v) => PIXEL_ID_RE.test(v))
      : [],
  );

  const perPixel = new Map<string, string>();
  if (Array.isArray(config.pixel_credentials)) {
    for (const item of config.pixel_credentials) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Partial<PixelCredentialEntry>;
      const pid = String(entry.pixel_id ?? "").trim();
      const tok =
        typeof entry.access_token === "string" ? entry.access_token.trim() : "";
      if (PIXEL_ID_RE.test(pid) && tok) {
        perPixel.set(pid, tok);
      }
    }
  }

  return ids.map((pixelId) => {
    const specific = perPixel.get(pixelId);
    if (specific) {
      return {
        pixelId,
        accessToken: specific,
        credentialSource: "per_pixel",
      };
    }
    if (sharedToken && (ids.length === 1 || validatedSet.has(pixelId))) {
      return {
        pixelId,
        accessToken: sharedToken,
        credentialSource: "shared",
      };
    }
    return {
      pixelId,
      accessToken: null,
      credentialSource: "missing",
    };
  });
}

export function isWebEventRuleEnabled(
  config: UniversalPixelConfig,
  eventName: AllowedWebEvent,
): boolean {
  if (eventName === "PageView") return true;
  if (eventName === "InitiateCheckout") {
    return config.ic_enabled !== false && config.ic_rule_type !== "s2s";
  }
  if (eventName === "Lead") {
    return Boolean(config.lead_enabled);
  }
  if (eventName === "AddToCart") {
    return Boolean(config.atc_enabled);
  }
  return false;
}

export function parseWebEventPayload(raw: unknown): ParsedWebEventPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;

  const eventName = body.eventName;
  const isAllowedWeb =
    typeof eventName === "string" &&
    (ALLOWED_WEB_EVENTS as readonly string[]).includes(eventName);
  const isTelemetry =
    eventName === "BrowserTelemetry" || eventName === "ScriptLoaded";

  if (!isAllowedWeb && !isTelemetry) {
    return null;
  }

  const eventId = typeof body.eventId === "string" ? body.eventId.trim() : "";
  if (!EVENT_ID_RE.test(eventId)) return null;

  const sourceUrl =
    typeof body.sourceUrl === "string" ? body.sourceUrl.trim() : "";
  const sanitizedSourceUrl = sanitizeEventSourceUrl(sourceUrl);
  if (!sanitizedSourceUrl) return null;

  let reportedEventName: AllowedWebEvent | undefined;
  if (eventName === "BrowserTelemetry") {
    const rep = body.reportedEventName;
    if (
      typeof rep === "string" &&
      (ALLOWED_WEB_EVENTS as readonly string[]).includes(rep)
    ) {
      reportedEventName = rep as AllowedWebEvent;
    } else {
      return null;
    }
  }

  const rawPixelId = typeof body.pixelId === "string" ? body.pixelId.trim() : "";
  const pixelId = PIXEL_ID_RE.test(rawPixelId) ? rawPixelId : undefined;

  const installToken =
    typeof body.installToken === "string" && body.installToken.trim().length <= 800
      ? body.installToken.trim()
      : null;
  const testSession =
    typeof body.testSession === "string" && body.testSession.trim().length <= 1500
      ? body.testSession.trim()
      : null;

  return {
    eventName: eventName as WebPayloadEvent,
    ...(reportedEventName ? { reportedEventName } : {}),
    ...(pixelId ? { pixelId } : {}),
    eventId,
    sourceUrl,
    sanitizedSourceUrl,
    fbp: validateFbp(body.fbp),
    fbc: validateFbc(body.fbc),
    contextToken: validateContextToken(body.contextToken),
    installToken,
    testSession,
  };
}

class InMemoryDedupCache {
  private entries = new Map<string, number>();
  private readonly ttlMs = 15 * 60 * 1000;

  claim(key: string, now = Date.now()): boolean {
    if (this.entries.size > 20_000) {
      for (const [k, exp] of this.entries.entries()) {
        if (exp <= now) this.entries.delete(k);
      }
    }
    const existing = this.entries.get(key);
    if (existing && existing > now) return false;
    this.entries.set(key, now + this.ttlMs);
    return true;
  }

  release(key: string) {
    this.entries.delete(key);
  }

  clear() {
    this.entries.clear();
  }
}

export const memoryWebEventDedup = new InMemoryDedupCache();

export async function dispatchUniversalWebEvent(
  input: {
    configId: string;
    eventName: AllowedWebEvent;
    eventId: string;
    sourceUrl: string;
    userAgent: string;
    clientIp: string;
    fbp?: string | null;
    fbc?: string | null;
    testEventCode?: string | null;
    destinations: ResolvedPixelDestination[];
    hasAlreadyClaimed?: (pixelId: string) => Promise<"claimed" | "duplicate" | "unavailable">;
    transport?: typeof fetch;
  },
): Promise<WebDispatchDestinationResult[]> {
  const sanitized = sanitizeEventSourceUrl(input.sourceUrl);
  if (!sanitized) {
    return input.destinations.map((d) => ({
      pixelId: d.pixelId,
      status: "validation_error",
    }));
  }

  const validIp = input.clientIp && isIP(input.clientIp) ? input.clientIp : null;
  const userAgent = input.userAgent.trim().slice(0, 512);
  const fbp = validateFbp(input.fbp ?? null);
  const fbc = validateFbc(input.fbc ?? null);
  const testCode =
    input.testEventCode && TEST_CODE_RE.test(input.testEventCode.trim())
      ? input.testEventCode.trim()
      : null;

  const userData: Record<string, string> = {};
  if (userAgent) userData.client_user_agent = userAgent;
  if (validIp) userData.client_ip_address = validIp;
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: input.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: input.eventId,
        action_source: "website",
        event_source_url: sanitized.href,
        user_data: userData,
      },
    ],
  };
  if (testCode) {
    payload.test_event_code = testCode;
  }

  const results: WebDispatchDestinationResult[] = [];

  for (const dest of input.destinations) {
    if (!PIXEL_ID_RE.test(dest.pixelId)) {
      results.push({ pixelId: dest.pixelId, status: "validation_error" });
      continue;
    }
    if (!dest.accessToken) {
      results.push({ pixelId: dest.pixelId, status: "missing_credential" });
      continue;
    }

    const dedupKey = `${input.configId}:${dest.pixelId}:${input.eventName}:${input.eventId}`;
    if (input.hasAlreadyClaimed) {
      const claim = await input.hasAlreadyClaimed(dest.pixelId);
      if (claim === "duplicate") {
        results.push({ pixelId: dest.pixelId, status: "duplicate" });
        continue;
      }
      if (claim === "unavailable") {
        results.push({ pixelId: dest.pixelId, status: "unavailable" });
        continue;
      }
    } else if (!memoryWebEventDedup.claim(dedupKey)) {
      results.push({ pixelId: dest.pixelId, status: "duplicate" });
      continue;
    }

    let res = await postMetaCapiEvents({
      pixelId: dest.pixelId,
      accessToken: dest.accessToken,
      payload,
      timeoutMs: 8000,
      transport: input.transport,
    });

    // Single controlled retry only on transient network/5xx errors.
    // Safe for web events because Meta deduplicates identical (event_name, event_id).
    if (
      res.classification === "unavailable" &&
      (res.httpStatus === undefined || res.httpStatus >= 500)
    ) {
      res = await postMetaCapiEvents({
        pixelId: dest.pixelId,
        accessToken: dest.accessToken,
        payload,
        timeoutMs: 8000,
        transport: input.transport,
      });
    }

    const status: MetaCapiClassification = res.classification;
    results.push({
      pixelId: dest.pixelId,
      status,
      ...(res.httpStatus !== undefined ? { httpStatus: res.httpStatus } : {}),
      ...(res.eventsReceived !== undefined ? { eventsReceived: res.eventsReceived } : {}),
      ...(res.metaErrorCode !== undefined ? { metaErrorCode: res.metaErrorCode } : {}),
      ...(res.metaErrorSubcode !== undefined ? { metaErrorSubcode: res.metaErrorSubcode } : {}),
      ...(res.fbtraceId !== undefined ? { fbtraceId: res.fbtraceId } : {}),
    });
  }

  return results;
}

export type BuildUniversalPixelScriptInput = {
  configId: string;
  pixelIds: string[];
  mode: DeliveryMode;
  endpoint: string;
  installToken: string | null;
  capiEnabled: boolean;
  allowedDomains?: string[];
  requireConsent?: boolean;
  icEnabled: boolean;
  icRuleType: string;
  icTexts: string[];
  leadEnabled: boolean;
  leadRuleType: string;
  leadRuleValue: string;
  atcEnabled: boolean;
  atcRuleType: string;
  atcRuleValue: string;
};

/**
 * Generates the universal client-side pixel script served at `/api/pixel.js?id=<UUID>`.
 * Supports all 3 delivery modes (`browser`, `server`, `both`), `trackSingle` per pixel,
 * shared `event_id` deduplication, real-action Lead/AddToCart rules, duplicate-tag guard,
 * SPA route tracking (ignoring same-URL history.pushState back-guards), dynamic DOM
 * event delegation, fast-redirect keepalive delivery, domain validation, consent control,
 * opaque test session isolation/expiry, and zero secret exposure.
 */
export function buildUniversalPixelScript(input: BuildUniversalPixelScriptInput): string {
  const mode = input.mode;
  const useBrowser = mode !== "server";
  const useServer = mode !== "browser";
  const checkoutHostsPattern = SUPPORTED_CHECKOUT_HOSTS.map((h) =>
    h.replace(/\./g, "\\\\."),
  ).join("|");

  const cfg = {
    configId: input.configId,
    pixelIds: input.pixelIds,
    mode,
    useBrowser,
    useServer,
    capiEnabled: input.capiEnabled,
    allowedDomains: Array.isArray(input.allowedDomains) ? input.allowedDomains : [],
    requireConsent: Boolean(input.requireConsent),
    endpoint: input.endpoint,
    installToken: input.installToken ?? "",
    icEnabled: input.icEnabled && input.icRuleType !== "s2s",
    icRuleType: input.icRuleType || "contains_text",
    icTexts: input.icTexts,
    leadEnabled: input.leadEnabled,
    leadRuleType: input.leadRuleType || "form_submit",
    leadRuleValue: (input.leadRuleValue || "").trim(),
    atcEnabled: input.atcEnabled,
    atcRuleType: input.atcRuleType || "css_selector",
    atcRuleValue: (input.atcRuleValue || "").trim(),
  };

  return `(function(){
  var CFG=${JSON.stringify(cfg)};
  function warn(code){
    try{ if(typeof console!=='undefined'&&console.warn) console.warn('[RRBFY pixel]',code); }catch(_e){}
  }
  function info(ev,id,st){
    try{ if(typeof console!=='undefined'&&console.info&&CFG._debug) console.info('[RRBFY pixel]',ev,id,st); }catch(_e){}
  }
  try{
    window.__rrbfyConfigs=window.__rrbfyConfigs||{};
    if(window.__rrbfyConfigs[CFG.configId]){
      warn('duplicate_script_ignored');
      return;
    }

    // Domain allowlist check for browser execution (Correction 7)
    var curHost=String((window.location&&window.location.hostname)||'').toLowerCase();
    function isDomainAuthorized(host,list){
      if(!host) return false;
      for(var i=0;i<list.length;i++){
        var d=String(list[i]||'').toLowerCase().trim();
        if(!d) continue;
        if(host===d||host.slice(-(d.length+1))==='.'+d) return true;
      }
      return false;
    }
    if(CFG.allowedDomains&&CFG.allowedDomains.length>0){
      if(!isDomainAuthorized(curHost,CFG.allowedDomains)){
        warn('unauthorized_domain');
        return;
      }
    }else{
      warn('legacy_no_domain_allowlist');
    }

    window.__rrbfyConfigs[CFG.configId]=true;

    var CHECKOUT_RE=new RegExp('(?:${checkoutHostsPattern}|hotmart\\\\.com\\\\/product)','i');
    var TEST_SESSION_KEY='rrbfy_test_session_'+CFG.configId;
    var TEST_SESSION_OWNER_KEY='rrbfy_test_session_owner';
    var TEST_SESSION_TTL_MS=15*60*1000;
    var CTX_KEY='rrbfy_ctx_v3';
    var CTX_CAMP_KEY='rrbfy_ctx_camp_v3';
    var urlParams=null;
    try{ urlParams=new URLSearchParams(window.location.search||''); }catch(_e){ urlParams=null; }

    function readSharedTestOwner(){
      try{
        if(window.__rrbfyTestSessionOwner && typeof window.__rrbfyTestSessionOwner==='string'){
          return window.__rrbfyTestSessionOwner;
        }
        if(typeof sessionStorage!=='undefined'){
          var rawOwn=sessionStorage.getItem(TEST_SESSION_OWNER_KEY);
          if(rawOwn){
            var parsedOwn=JSON.parse(rawOwn);
            if(parsedOwn && typeof parsedOwn.configId==='string' && Number(parsedOwn.exp)>Date.now()){
              window.__rrbfyTestSessionOwner=parsedOwn.configId;
              return parsedOwn.configId;
            }
            sessionStorage.removeItem(TEST_SESSION_OWNER_KEY);
          }
        }
      }catch(_e){}
      return '';
    }

    function writeSharedTestOwner(ownerId,exp){
      window.__rrbfyTestSessionOwner=ownerId;
      try{
        if(typeof sessionStorage!=='undefined'){
          sessionStorage.setItem(TEST_SESSION_OWNER_KEY,JSON.stringify({configId:ownerId,exp:exp}));
        }
      }catch(_e){}
    }

    function clearTestSession(blockProductionOnThisPage){
      testSession='';
      testSessionPixelId='';
      testSessionReady=false;
      pendingTestEvents=[];
      if(blockProductionOnThisPage) testSessionBlocked=true;
      CFG._debug=false;
      try{
        if(typeof sessionStorage!=='undefined'){
          sessionStorage.removeItem(TEST_SESSION_KEY);
          var rawOwn=sessionStorage.getItem(TEST_SESSION_OWNER_KEY);
          if(rawOwn){
            var parsedOwn=JSON.parse(rawOwn);
            if(!parsedOwn || parsedOwn.configId===CFG.configId){
              sessionStorage.removeItem(TEST_SESSION_OWNER_KEY);
            }
          }
        }
      }catch(_e){}
      if(window.__rrbfyTestSessionOwner===CFG.configId && !blockProductionOnThisPage){
        window.__rrbfyTestSessionOwner='';
      }
    }

    function stripTestParamsFromUrl(){
      try{
        if(!window.location||!window.history||typeof window.history.replaceState!=='function') return;
        var u=new URL(window.location.href);
        var changed=false;
        ['rrbfy_ts','rrbfy_ts_for','rrbfy_test_session'].forEach(function(k){
          if(u.searchParams.has(k)){ u.searchParams.delete(k); changed=true; }
        });
        if(changed){
          window.history.replaceState(null,'',u.pathname+(u.search?u.search:'')+(u.hash||''));
        }
      }catch(_e){ warn('strip_test_params_failed'); }
    }

    var testSession='';
    var testSessionPixelId='';
    var testSessionReady=true;
    var testSessionBlocked=false;
    var pendingTestEvents=[];
    var qsTs=urlParams?(urlParams.get('rrbfy_ts')||''):'';
    var qsTsFor=urlParams?(urlParams.get('rrbfy_ts_for')||''):'';
    var sharedOwner=readSharedTestOwner();
    var qsTargetsAnother=Boolean(
      (qsTs && qsTsFor && qsTsFor!==CFG.configId) ||
      (sharedOwner && sharedOwner!==CFG.configId)
    );

    if(qsTs && qsTsFor && qsTsFor!==CFG.configId){
      writeSharedTestOwner(qsTsFor,Date.now()+TEST_SESSION_TTL_MS);
    }

    // If an isolated test session targeting ANOTHER script is active on this page
    // (detected via URL params, shared window state, or sessionStorage owner),
    // suppress all production tracking from this unrelated script!
    if(qsTargetsAnother){
      warn('suppressed_by_other_test_session');
    }

    try{
      if(qsTs && !qsTargetsAnother){
        testSession=qsTs.trim();
        testSessionPixelId='';
        testSessionReady=false; // MUST resolve authoritative sessionPixelId on server BEFORE any fbq init or PageView!
        var exp=Date.now()+TEST_SESSION_TTL_MS;
        writeSharedTestOwner(CFG.configId,exp);
        if(typeof sessionStorage!=='undefined'){
          sessionStorage.setItem(TEST_SESSION_KEY,JSON.stringify({key:testSession,exp:exp,configId:CFG.configId,pixelId:''}));
        }
      }else if(!qsTargetsAnother && typeof sessionStorage!=='undefined'){
        var rawSess=sessionStorage.getItem(TEST_SESSION_KEY);
        if(rawSess){
          var parsedSess=null;
          try{ parsedSess=JSON.parse(rawSess); }catch(_e){ parsedSess=null; }
          if(parsedSess&&typeof parsedSess.key==='string'&&parsedSess.configId===CFG.configId&&Number(parsedSess.exp)>Date.now()){
            testSession=parsedSess.key;
            testSessionPixelId=typeof parsedSess.pixelId==='string'?parsedSess.pixelId:'';
            writeSharedTestOwner(CFG.configId,Number(parsedSess.exp));
            // ALWAYS revalidate restored sessions with the server before any fbq init or dispatch!
            testSessionReady=false;
          }else{
            sessionStorage.removeItem(TEST_SESSION_KEY);
            // Expired session in this tab: block accidental production firing on this test page load.
            testSessionBlocked=true;
            writeSharedTestOwner(CFG.configId,Date.now()+TEST_SESSION_TTL_MS);
          }
        }
      }
    }catch(_e){ warn('test_session_storage_unavailable'); }

    // ONLY strip test parameters if this script actually owns the session (never consume another script's params!)
    if(!qsTargetsAnother && urlParams && (urlParams.has('rrbfy_ts')||urlParams.has('rrbfy_ts_for')||urlParams.has('rrbfy_test_session'))){
      stripTestParamsFromUrl();
    }
    CFG._debug=Boolean(testSession);

    // Synchronized consent handling (Etapa 4)
    function isConsentAllowed(){
      if(CFG.requireConsent||window.__rrbfyConsentRequired){
        return window.__rrbfyConsent===true;
      }
      return window.__rrbfyConsent!==false;
    }
    var consentGranted=isConsentAllowed();

    function makeUuid(){
      try{
        if(window.crypto&&typeof window.crypto.randomUUID==='function') return window.crypto.randomUUID();
      }catch(_e){}
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){
        var r=Math.random()*16|0,v=c==='x'?r:(r&0x3|0x8);
        return v.toString(16);
      });
    }

    function readCookie(name){
      try{
        var raw=document.cookie||'';
        var parts=raw.split(';');
        for(var i=0;i<parts.length;i++){
          var p=parts[i].trim();
          if(p.indexOf(name+'=')===0) return decodeURIComponent(p.slice(name.length+1));
        }
      }catch(_e){ warn('cookie_read_failed'); }
      return '';
    }

    function getFbp(){
      if(!consentGranted) return '';
      var v=readCookie('_fbp');
      return /^fb\\.\\d+\\.\\d+\\.[a-z0-9_.-]{4,128}$/i.test(v)?v:'';
    }

    function getFbc(){
      if(!consentGranted) return '';
      var cookieVal=readCookie('_fbc');
      var validCookie=/^fb\\.\\d+\\.\\d+\\.[a-z0-9_.-]{4,512}$/i.test(cookieVal)?cookieVal:'';
      try{
        var fbclid=urlParams?urlParams.get('fbclid'):'';
        if(fbclid&&/^[a-z0-9_.-]{4,400}$/i.test(fbclid)){
          if(validCookie){
            var cParts=validCookie.split('.');
            var cClickId=cParts.length>=4?cParts.slice(3).join('.'):'';
            if(cClickId===fbclid) return validCookie;
          }
          return 'fb.1.'+Date.now()+'.'+fbclid;
        }
      }catch(_e){}
      return validCookie;
    }

    function currentCampaignSignature(){
      if(!urlParams) return '';
      var parts=[];
      ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','fbclid','gclid'].forEach(function(k){
        var v=urlParams.get(k);
        if(v&&v.trim()) parts.push(k+'='+v.trim());
      });
      return parts.join('&');
    }

    // Single unified context token shared with utm-script.js and ALL pixel.js instances (Etapa 1).
    function getContextToken(){
      if(!consentGranted) return '';
      var tok='';
      try{
        var campSig=currentCampaignSignature();
        if(window.__rrbfyCtx&&typeof window.__rrbfyCtx.token==='string'&&/^rctx_[a-f0-9]{16,32}$/i.test(window.__rrbfyCtx.token)){
          if(!campSig||window.__rrbfyCtx.campSig===campSig){
            return window.__rrbfyCtx.token;
          }
        }
        var prevCamp=typeof sessionStorage!=='undefined'?(sessionStorage.getItem(CTX_CAMP_KEY)||''):'';
        var shouldRotate=Boolean(campSig && campSig!==prevCamp);
        if(!shouldRotate){
          if(typeof sessionStorage!=='undefined') tok=sessionStorage.getItem(CTX_KEY)||'';
          if(!tok&&typeof localStorage!=='undefined') tok=localStorage.getItem(CTX_KEY)||'';
        }
        if(shouldRotate||!/^rctx_[a-f0-9]{16,32}$/i.test(tok)){
          var hex=makeUuid().replace(/-/g,'').slice(0,20).toLowerCase();
          tok='rctx_'+hex;
          try{ if(typeof sessionStorage!=='undefined'){ sessionStorage.setItem(CTX_KEY,tok); if(campSig) sessionStorage.setItem(CTX_CAMP_KEY,campSig); } }catch(_e){}
          try{ if(typeof localStorage!=='undefined') localStorage.setItem(CTX_KEY,tok); }catch(_e){}
        }
        window.__rrbfyCtx={token:tok,campSig:campSig||prevCamp};
      }catch(_e){ warn('context_token_unavailable'); return ''; }
      return /^rctx_[a-f0-9]{16,32}$/i.test(tok)?tok:'';
    }

    function sanitizedHref(){
      try{
        var u=new URL(window.location.href);
        u.hash='';
        ['email','e-mail','mail','phone','telefone','tel','celular','whatsapp','cpf','cnpj','doc','documento','name','nome','token','access_token','password','senha','rrbfy_test_session','rrbfy_ts','rrbfy_ts_for'].forEach(function(k){
          u.searchParams.delete(k);
        });
        return u.toString();
      }catch(_e){ return String(window.location.href||'').split('#')[0]; }
    }

    function activeBrowserPixelIds(){
      if(testSession){
        // Strict isolation: NEVER fire browser events for any pixel until server resolves exact sessionPixelId!
        if(!testSessionPixelId) return [];
        return CFG.pixelIds.filter(function(pid){ return pid===testSessionPixelId; });
      }
      return CFG.pixelIds;
    }

    function ensureFbqInit(){
      try{
      if(!CFG.useBrowser||!consentGranted) return;
      var pids=activeBrowserPixelIds();
      if(pids.length===0) return;
      if(!window.fbq){
        !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
        n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
        document,'script','https://connect.facebook.net/en_US/fbevents.js');
      }
      try{ window.fbq.disablePushState=true; }catch(_e){}
      window.__rrbfyInitPids=window.__rrbfyInitPids||{};
      pids.forEach(function(pid){
        if(!window.__rrbfyInitPids[pid]){
          window.fbq('init',pid);
          window.__rrbfyInitPids[pid]=true;
        }
      });
      }catch(_e){ warn('fbq_init_failed'); }
    }

    if(!qsTargetsAnother && !testSessionBlocked && (!testSession||testSessionReady)){
      ensureFbqInit();
    }

    function flushPendingTestEvents(){
      if(!consentGranted){
        pendingTestEvents=[];
        return;
      }
      if(!testSession||!testSessionReady||!testSessionPixelId||testSessionBlocked) return;
      ensureFbqInit();
      var queue=pendingTestEvents.slice();
      pendingTestEvents=[];
      queue.forEach(function(item){
        dispatchResolvedEvent(item.eventName,item.eventId);
      });
    }

    function postEvent(payload, onResolved){
      var json=JSON.stringify(payload);
      if(typeof fetch==='function'){
        try{
          // The isolated same-origin Preview requires its existing Vercel auth cookie.
          // Never attach cookies to cross-origin collectors or ordinary production events.
          var sameOriginTest=false;
          try{
            sameOriginTest=Boolean(testSession && new URL(CFG.endpoint).origin===window.location.origin);
          }catch(_e){}
          fetch(CFG.endpoint,{
            method:'POST',
            mode:'cors',
            credentials:sameOriginTest?'same-origin':'omit',
            // Send only the origin, never the temporary session query string.
            referrerPolicy:'strict-origin',
            keepalive:true,
            headers:{'Content-Type':'application/json'},
            body:json
          }).then(function(r){
            if(!r) return;
            if(CFG._debug && typeof r.status==='number' && r.status>=400) warn('capi_http_'+r.status);
            return (typeof r.json==='function'?r.json():Promise.resolve(null)).then(function(data){
              if(data&&(data.error==='invalid_test_session'||data.sessionStatus==='expired'||data.sessionStatus==='ended'||data.sessionStatus==='mismatch'||data.sessionStatus==='not_found')){
                warn('test_session_cleared');
                // NEVER resend an expired/ended/invalid test event OR turn subsequent clicks on this test page into production!
                clearTestSession(true);
                return;
              }
              if(data&&data.sessionPixelId&&testSession){
                var resolvedPid=String(data.sessionPixelId);
                if(CFG.pixelIds.indexOf(resolvedPid)===-1){
                  warn('test_session_pixel_mismatch');
                  clearTestSession(true);
                  return;
                }
                testSessionPixelId=resolvedPid;
                testSessionReady=true;
                try{
                  if(typeof sessionStorage!=='undefined'){
                    var raw=sessionStorage.getItem(TEST_SESSION_KEY);
                    if(raw){
                      var p=JSON.parse(raw);
                      p.pixelId=testSessionPixelId;
                      sessionStorage.setItem(TEST_SESSION_KEY,JSON.stringify(p));
                    }
                  }
                }catch(_e){}
                if(typeof onResolved==='function') onResolved(resolvedPid);
              }
              info(payload.eventName,payload.eventId,data&&data.status);
            });
          }).catch(function(){ warn('capi_transport_failed'); });
          return;
        }catch(_e){ warn('fetch_unavailable'); }
      }
      if(typeof navigator!=='undefined'&&typeof navigator.sendBeacon==='function'){
        try{
          var blob=new Blob([json],{type:'application/json'});
          navigator.sendBeacon(CFG.endpoint,blob);
        }catch(_e){ warn('beacon_failed'); }
      }
    }

    var lastFired={};
    function canFire(actionKey,cooldownMs){
      var now=Date.now();
      var prev=lastFired[actionKey]||0;
      if(now-prev<cooldownMs) return false;
      lastFired[actionKey]=now;
      return true;
    }

    function checkSessionExpiryBeforeEmit(){
      if(!testSession) return;
      try{
        if(typeof sessionStorage!=='undefined'){
          var raw=sessionStorage.getItem(TEST_SESSION_KEY);
          if(!raw){ clearTestSession(true); return; }
          var p=JSON.parse(raw);
          if(!p||Number(p.exp)<=Date.now()||p.configId!==CFG.configId){
            clearTestSession(true);
          }
        }
      }catch(_e){ clearTestSession(true); }
    }

    function dispatchResolvedEvent(eventName,eventId){
      var href=sanitizedHref();
      var fbp=getFbp();
      var fbc=getFbc();
      var ctxTok=getContextToken();
      var targetBrowserPids=activeBrowserPixelIds();

      if(CFG.useBrowser&&window.fbq){
        targetBrowserPids.forEach(function(pid){
          if(!window.__rrbfyInitPids || !window.__rrbfyInitPids[pid]) return;
          var fired=false;
          try{
            window.fbq('trackSingle',pid,eventName,{},{eventID:eventId});
            fired=true;
          }catch(_e){ warn('fbq_track_failed'); }
          if(fired&&testSession){
            postEvent({
              eventName:'BrowserTelemetry',
              reportedEventName:eventName,
              pixelId:pid,
              eventId:eventId,
              sourceUrl:href,
              contextToken:ctxTok||undefined,
              testSession:testSession
            });
          }
        });
      }

      if(CFG.useServer&&(CFG.capiEnabled||testSession)){
        postEvent({
          eventName:eventName,
          eventId:eventId,
          sourceUrl:href,
          fbp:fbp||undefined,
          fbc:fbc||undefined,
          contextToken:ctxTok||undefined,
          installToken:CFG.installToken||undefined,
          testSession:testSession||undefined
        });
      }else if(CFG.useServer&&!CFG.capiEnabled&&!testSession){
        warn('capi_domain_not_configured');
      }
    }

    function emit(eventName,actionKey,cooldownMs){
      if(eventName==='Purchase'){
        warn('purchase_blocked_on_browser');
        return null;
      }
      if(eventName!=='PageView'&&eventName!=='InitiateCheckout'&&eventName!=='Lead'&&eventName!=='AddToCart'){
        warn('unsupported_event');
        return null;
      }
      if(qsTargetsAnother){
        warn('suppressed_by_other_test_session');
        return null;
      }
      if(!consentGranted){
        warn('consent_required');
        return null;
      }
      checkSessionExpiryBeforeEmit();
      if(testSessionBlocked){
        warn('test_session_ended_no_prod_fallback');
        return null;
      }
      if(!canFire(actionKey||eventName,cooldownMs===undefined?4000:cooldownMs)) return null;

      var eventId='rrbfy_web_'+makeUuid();

      // Defer browser init & event dispatch until server resolves sessionPixelId (Etapa 2)
      if(testSession&&!testSessionReady){
        pendingTestEvents.push({eventName:eventName,eventId:eventId});
        return eventId;
      }

      dispatchResolvedEvent(eventName,eventId);
      return eventId;
    }

    // Resolve active test session on server BEFORE any browser fbq('init') or PageView fires!
    if(testSession){
      postEvent({
        eventName:'ScriptLoaded',
        eventId:'rrbfy_load_'+makeUuid(),
        sourceUrl:sanitizedHref(),
        contextToken:getContextToken()||undefined,
        testSession:testSession
      },function(){
        flushPendingTestEvents();
      });
    }

    // A page view must be emitted once per actual route, not once per consent button click.
    var pageViewRoute=null;
    function emitPageViewForCurrentRoute(){
      var route=(window.location.pathname||'/')+(window.location.search||'');
      if(pageViewRoute===route) return;
      if(emit('PageView','pv:'+route,2000)) pageViewRoute=route;
    }

    // Global synchronized consent API shared across UTM and all Pixel configs (Etapa 4)
    window.__rrbfyConsentListeners=window.__rrbfyConsentListeners||[];
    window.__rrbfyConsentListeners.push(function(granted){
      consentGranted=Boolean(granted);
      if(!consentGranted){
        // Immediately drop any queued events when consent is revoked!
        if(pendingTestEvents.some(function(item){return item.eventName==='PageView';})) pageViewRoute=null;
        pendingTestEvents=[];
        return;
      }
      if(!qsTargetsAnother && !testSessionBlocked){
        if(!testSession||testSessionReady) ensureFbqInit();
        emitPageViewForCurrentRoute();
      }
    });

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
    window.RRBFY.endTestSession=function(){
      clearTestSession(true);
    };
    window.RRBFY.track=function(name,opts){
      if(name==='Purchase'){
        warn('purchase_blocked_on_browser');
        return null;
      }
      if(name==='Lead'&&!CFG.leadEnabled){ warn('lead_rule_disabled'); return null; }
      if(name==='AddToCart'&&!CFG.atcEnabled){ warn('atc_rule_disabled'); return null; }
      if(name==='InitiateCheckout'&&!CFG.icEnabled){ warn('ic_rule_disabled'); return null; }
      return emit(name,(opts&&opts.key)||('api:'+name),opts&&opts.cooldownMs);
    };

    // Initial PageView
    var lastRoute=(window.location.pathname||'/')+(window.location.search||'');
    emitPageViewForCurrentRoute();

    // SPA route-change tracking (ignores history.pushState back-guards on the same URL!)
    function checkRoute(){
      var nextRoute=(window.location.pathname||'/')+(window.location.search||'');
      if(nextRoute!==lastRoute){
        lastRoute=nextRoute;
        emitPageViewForCurrentRoute();
      }
    }
    if(typeof window.addEventListener==='function'){
      window.addEventListener('popstate',checkRoute);
    }
    if(typeof history!=='undefined'&&!window.__rrbfyHistoryPatched){
      window.__rrbfyHistoryPatched=true;
      ['pushState','replaceState'].forEach(function(fn){
        if(typeof history[fn]==='function'){
          var orig=history[fn];
          history[fn]=function(){
            var ret=orig.apply(this,arguments);
            try{ setTimeout(checkRoute,0); }catch(_e){}
            return ret;
          };
        }
      });
    }

    function matchesSelector(el,sel){
      if(!el||!sel||typeof el.matches!=='function') return false;
      try{ return el.matches(sel); }catch(_e){ warn('invalid_css_selector'); return false; }
    }

    function isCheckoutAnchorOrButton(el,anc){
      var href=((anc&&anc.href)||(el&&el.getAttribute&&el.getAttribute('href'))||'').toLowerCase();
      var txt=((el&&(el.innerText||el.value||el.textContent))||'').trim().toLowerCase();
      var hasClass=Boolean(el&&el.classList&&(el.classList.contains('checkout')||el.classList.contains('exit-buy')));
      var explicitAttr=Boolean(el&&el.getAttribute&&el.getAttribute('data-rrbfy-event')==='InitiateCheckout');
      if(explicitAttr) return true;
      if(CFG.icRuleType==='css_selector'){
        var sel=CFG.icTexts.join(',');
        return Boolean((sel&&matchesSelector(el,sel))||CHECKOUT_RE.test(href));
      }
      if(CFG.icRuleType==='url_contains'){
        return Boolean((CFG.icTexts.length>0&&CFG.icTexts.some(function(t){return href.indexOf(t)!==-1;}))||CHECKOUT_RE.test(href));
      }
      return Boolean((CFG.icTexts.length>0&&CFG.icTexts.some(function(t){return txt.indexOf(t)!==-1;}))||CHECKOUT_RE.test(href)||hasClass);
    }

    function isAtcMatch(el,anc){
      if(!CFG.atcEnabled||!el) return false;
      if(el.getAttribute&&el.getAttribute('data-rrbfy-event')==='AddToCart') return true;
      var val=CFG.atcRuleValue;
      if(!val) return false;
      if(CFG.atcRuleType==='css_selector') return matchesSelector(el,val);
      if(CFG.atcRuleType==='url_contains'){
        var href=((anc&&anc.href)||(el.getAttribute&&el.getAttribute('href'))||'').toLowerCase();
        return href.indexOf(val.toLowerCase())!==-1;
      }
      if(CFG.atcRuleType==='contains_text'){
        var txt=String(el.innerText||el.value||el.textContent||'').toLowerCase();
        return val.toLowerCase().split('|').some(function(t){ var s=t.trim(); return s&&txt.indexOf(s)!==-1; });
      }
      return false;
    }

    function isLeadClickMatch(el,anc){
      if(!CFG.leadEnabled||!el) return false;
      if(el.getAttribute&&el.getAttribute('data-rrbfy-event')==='Lead') return true;
      var val=CFG.leadRuleValue;
      if(!val) return false;
      if(CFG.leadRuleType==='css_selector') return matchesSelector(el,val);
      if(CFG.leadRuleType==='url_contains'){
        var href=((anc&&anc.href)||(el.getAttribute&&el.getAttribute('href'))||'').toLowerCase();
        return href.indexOf(val.toLowerCase())!==-1;
      }
      return false;
    }

    // Event delegation in capture phase handles dynamic elements and JS redirects (e.g., .exit-buy)
    if(CFG.icEnabled||CFG.atcEnabled||CFG.leadEnabled){
      document.addEventListener('click',function(ev){
        if(!ev||ev.isTrusted===false) return;
        var tgt=ev.target;
        var el=tgt&&tgt.closest?tgt.closest('a,button,[role="button"],input[type="submit"],[data-rrbfy-event]'):null;
        var anc=tgt&&tgt.closest?tgt.closest('a[href]'):null;
        if(!el&&!anc) return;
        var keyBase=((anc&&anc.href)||((el&&(el.id||el.getAttribute&&el.getAttribute('data-cta')||el.className))||''))+'';
        if(CFG.icEnabled&&isCheckoutAnchorOrButton(el,anc)){
          emit('InitiateCheckout','ic:'+keyBase,4000);
        }
        if(CFG.atcEnabled&&isAtcMatch(el,anc)){
          emit('AddToCart','atc:'+keyBase,3000);
        }
        if(CFG.leadEnabled&&isLeadClickMatch(el,anc)){
          emit('Lead','lead_click:'+keyBase,5000);
        }
      },true);
    }

    // Real form submission handler for Lead (never fires on random clicks)
    if(CFG.leadEnabled&&(CFG.leadRuleType==='form_submit'||CFG.leadRuleType==='css_selector')){
      document.addEventListener('submit',function(ev){
        if(!ev||ev.isTrusted===false) return;
        var form=ev.target;
        if(!form) return;
        var val=CFG.leadRuleValue;
        var matched=false;
        if(val){
          matched=matchesSelector(form,val)||(form.id&&form.id===val)||(form.getAttribute&&form.getAttribute('action')&&String(form.getAttribute('action')).indexOf(val)!==-1);
        }else{
          // Only genuine lead-capture forms containing email/tel inputs
          matched=Boolean(form.querySelector&&form.querySelector('input[type="email"],input[name*="email" i],input[type="tel"],input[name*="phone" i],input[name*="whats" i]'));
        }
        if(matched){
          emit('Lead','lead_form:'+(form.id||form.getAttribute&&form.getAttribute('action')||'default'),5000);
        }
      },true);
    }
  }catch(err){
    warn('init_failed');
  }
})();`;
}
