import { extractTestShortId } from "@/lib/tracking/sck";

export type CheckoutTestContext = { source_url: string; user_agent: string; captured_at: string };
export function makeCheckoutTestContext(testUrl: string, testId: string, userAgent: string, now = new Date()) {
  let url: URL;
  try { url = new URL(testUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname !== "pay.hotmart.com" || url.port || url.username || url.password || !/^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return null;
  if (extractTestShortId(url.searchParams.get("utm_term")) !== testId.slice(0,8).toLowerCase()) return null;
  if (!userAgent.trim()) return null;
  const source_url = url.origin + url.pathname;
  const packed = ["utm_source","utm_campaign","utm_medium","utm_content","utm_term"].map(k=>url.searchParams.get(k) ?? "").join("|");
  url.searchParams.set("sck",packed);
  url.searchParams.set("xcod",packed);
  const context: CheckoutTestContext = {source_url, user_agent:userAgent.trim().slice(0,512), captured_at:now.toISOString()};
  return { checkoutUrl:url.toString(), context };
}
export function verifiedCheckoutTestContext(raw: unknown, testUrl: string, testId: string, orderShortId: string, now = Date.now()): CheckoutTestContext | null {
  if (!raw || typeof raw !== "object" || testId.slice(0,8).toLowerCase() !== orderShortId) return null;
  const ctx = raw as Partial<CheckoutTestContext>;
  if (typeof ctx.user_agent !== "string" || typeof ctx.source_url !== "string" || typeof ctx.captured_at !== "string") return null;
  const captured = Date.parse(ctx.captured_at);
  if (!Number.isFinite(captured) || captured > now || now-captured > 7*24*60*60*1000) return null;
  const verified = makeCheckoutTestContext(testUrl,testId,ctx.user_agent,new Date(captured));
  return verified?.context.source_url === ctx.source_url ? verified.context : null;
}
