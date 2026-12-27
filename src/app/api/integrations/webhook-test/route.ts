import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { getTrackingSigningSecret } from "@/lib/tracking/install-signature";
import { verifyWebhookTest } from "@/lib/tracking/webhook-test-proof";
import { WEBHOOK_TEST_MESSAGE } from "@/lib/tracking/test-receipts";

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  if (!isAdminConfigured || !getTrackingSigningSecret()) return reply({ok:false,error:"Histórico indisponível."},503);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ok:false,error:"Não autenticado."},401);
  const params = new URL(request.url).searchParams;
  const dashboardId = params.get("dashboardId") ?? "";
  const webhookId = params.get("webhookId") ?? "";
  if (!uuid.test(dashboardId) || !uuid.test(webhookId)) return reply({ok:false,error:"Selecione o webhook deste dashboard."},400);
  const admin = createAdminClient();
  const { data: dash, error: dashError } = await admin.from("dashboards").select("id").eq("id",dashboardId).eq("user_id",user.id).maybeSingle();
  if (dashError) return reply({ok:false,error:"Falha ao consultar o dashboard."},503);
  if (!dash) return reply({ok:false,error:"Dashboard não encontrado."},404);
  const { data: config, error: configError } = await admin.from("webhooks_config").select("id,created_at,status")
    .eq("id",webhookId).eq("user_id",user.id).eq("dashboard_id",dashboardId).eq("platform","hotmart").maybeSingle();
  if (configError) return reply({ok:false,error:"Falha ao consultar o webhook."},503);
  if (!config) return reply({ok:false,error:"Webhook não encontrado neste dashboard."},404);
  const { data, error } = await admin.from("webhook_events")
    .select("event_type,created_at,proof:payload->__rrbfy_webhook_test").eq("user_id",user.id).eq("dashboard_id",dashboardId)
    .eq("platform","hotmart").eq("status","ignored").eq("error_message",WEBHOOK_TEST_MESSAGE)
    .eq("payload->__rrbfy_webhook_test->>config_id",webhookId).gte("created_at",config.created_at)
    .order("created_at",{ascending:false}).limit(20);
  if (error) return reply({ok:false,error:"Não foi possível consultar os recibos."},503);
  const receipts = new Map<string,{id:string;event_type:string;created_at:string}>();
  for (const row of data??[]) {
    const proof = verifyWebhookTest(row.proof,webhookId,row.event_type);
    if (!proof || Date.parse(proof.received_at) < Date.parse(config.created_at)) continue;
    receipts.set(proof.nonce,{id:proof.nonce,event_type:proof.event_type,created_at:proof.received_at});
  }
  return reply({ok:true,active:config.status==="active",receipts:[...receipts.values()].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))});
}
