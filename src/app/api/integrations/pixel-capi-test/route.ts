import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { CAPI_TEST_EVENT, CAPI_TEST_PURCHASE, sendCapiTest, validCapiTestCode } from "@/lib/meta/capi-test";
import { TEST_CONFIG_ID, TEST_PIXEL_ID } from "@/lib/meta/web-event-test";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);
  const origin = new URL(request.url).origin;
  if (request.headers.get("origin") !== origin) return reply({ ok: false, error: "Origem da solicitação inválida." }, 403);
  if (!request.headers.get("content-type")?.includes("application/json")) return reply({ ok: false, error: "Envie JSON." }, 415);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const raw: unknown = await request.json().catch(() => null);
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const simulatedPurchase = body.kind === "simulated_purchase";
  if (body.kind !== undefined && body.kind !== "diagnostic" && !simulatedPurchase) return reply({ok:false,error:"Tipo de teste inválido."},400);
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const dashboardId = typeof body.dashboardId === "string" ? body.dashboardId.trim() : "";
  if (!uuid.test(id) || !uuid.test(dashboardId) || body.confirm !== true) {
    return reply({ ok: false, error: "Selecione o dashboard, o Pixel e confirme o envio de teste." }, 400);
  }
  const { data: dashboard, error: dashboardError } = await supabase.from("dashboards")
    .select("id").eq("id", dashboardId).eq("user_id", user.id).maybeSingle();
  if (dashboardError) return reply({ ok: false, error: "Falha ao verificar o dashboard." }, 500);
  if (!dashboard) return reply({ ok: false, error: "Dashboard não encontrado." }, 404);
  // Never accept tokens, test codes or destination pixel IDs from the client.
  const { data: pixel, error } = await supabase.from("pixels_config")
    .select("id,pixel_id,access_token,test_event_code,status,delivery_method")
    .eq("id", id).eq("user_id", user.id).eq("dashboard_id", dashboardId).eq("platform", "meta").maybeSingle();
  if (error) return reply({ ok: false, error: "Falha ao consultar o Pixel." }, 500);
  if (!pixel) return reply({ ok: false, error: "Pixel não encontrado neste dashboard." }, 404);
  if (pixel.status !== "active" || pixel.delivery_method === "browser") return reply({ ok: false, error: "Ative o Pixel e o envio pelo servidor." }, 409);
  const code = String(pixel.test_event_code ?? "").trim();
  const token = String(pixel.access_token ?? "").trim();
  const pixelId = String(pixel.pixel_id ?? "").trim();
  if (!validCapiTestCode(code) || !token || !/^\d{5,32}$/.test(pixelId)) {
    return reply({ ok: false, error: "Configure um único ID Meta, o token CAPI e um código TEST válido antes de enviar." }, 400);
  }
  if (simulatedPurchase && (id !== TEST_CONFIG_ID || pixelId !== TEST_PIXEL_ID)) return reply({ok:false,error:"Purchase simulado disponível somente no pixel de teste dedicado."},403);
  const userAgent = request.headers.get("user-agent") ?? "";
  if (!userAgent.trim()) return reply({ ok: false, error: "Abra este teste pelo navegador." }, 400);

  const result = await sendCapiTest({
    pixelId, accessToken: token, testEventCode: code, sourceUrl: origin + "/integracoes", userAgent, simulatedPurchase,
  });
  return reply({ ok: true, result, pixelId, eventName: simulatedPurchase ? CAPI_TEST_PURCHASE : CAPI_TEST_EVENT, checkedAt: new Date().toISOString() });
}
