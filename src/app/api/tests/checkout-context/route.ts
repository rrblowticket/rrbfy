import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { makeCheckoutTestContext } from "@/lib/tracking/checkout-test-context";
import { TEST_CONFIG_ID, TEST_PIXEL_ID } from "@/lib/meta/web-event-test";

const reply=(body:Record<string,unknown>,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(request: Request) {
  if (!isSupabaseConfigured) return reply({ok:false,error:"Supabase indisponível."},503);
  if(request.headers.get("origin")!==new URL(request.url).origin) return reply({ok:false,error:"Origem inválida."},403);
  const body=await request.json().catch(()=>null) as {testId?:string; dashboardId?:string; confirm?:boolean}|null;
  if(!body || body.confirm!==true || !/^[0-9a-f-]{36}$/i.test(body.testId??"") || !/^[0-9a-f-]{36}$/i.test(body.dashboardId??"")) return reply({ok:false,error:"Confirme o teste."},400);
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return reply({ok:false,error:"Não autenticado."},401);
  const {data: pixel}=await supabase.from("pixels_config").select("id").eq("id",TEST_CONFIG_ID).eq("pixel_id",TEST_PIXEL_ID).eq("user_id",user.id).eq("dashboard_id",body.dashboardId!).eq("status","active").maybeSingle();
  if(!pixel) return reply({ok:false,error:"Abertura rastreada disponível somente no dashboard com o pixel dedicado a testes."},403);
  const {data: test,error}=await supabase.from("tracking_tests").select("id,details,test_url").eq("id",body.testId!).eq("user_id",user.id).eq("platform","hotmart").eq("details->>dashboard_id",body.dashboardId!).eq("status","pending").maybeSingle();
  if(error || !test) return reply({ok:false,error:"Teste pendente não encontrado."},404);
  const context=makeCheckoutTestContext(test.test_url,test.id,request.headers.get("user-agent")??"");
  if(!context) return reply({ok:false,error:"Use o link direto https://pay.hotmart.com do checkout e abra pelo navegador."},400);
  const details=(test.details??{}) as Record<string,unknown>;
  if(details.checkout_context) return reply({ok:false,error:"Este teste já possui contexto. Crie outro para uma nova visita."},409);
  const result=await supabase.from("tracking_tests").update({details:{...details,checkout_context:context.context},test_url:context.checkoutUrl}).eq("id",test.id).eq("user_id",user.id).eq("status","pending").is("details->>checkout_context",null).select("id").maybeSingle();
  if(result.error || !result.data) return reply({ok:false,error:"Não foi possível registrar a abertura rastreada."},409);
  return reply({ok:true,checkoutUrl:context.checkoutUrl});
}
