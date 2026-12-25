import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { fetchPublicPage, publicPageUrl } from "@/lib/tracking/public-page-fetch";
import { diagnosticUrl, diagnosePage } from "@/lib/tracking/page-diagnostic";

export const runtime = "nodejs";
export const maxDuration = 25;

const attempts = new Map<string,{count:number;until:number}>();
function rateAllowed(userId:string) {
  const now=Date.now();
  for(const [id,v] of attempts) if(v.until<=now) attempts.delete(id);
  let item=attempts.get(userId);
  if(!item) {
    if(attempts.size>=1000) return false;
    item={count:0,until:now+60_000}; attempts.set(userId,item);
  }
  if(item.count>=5)return false;
  item.count++;return true;
}
const respond=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

export async function POST(request:Request) {
  const requestOrigin=new URL(request.url).origin;
  if(request.headers.get("origin")!==requestOrigin || !request.headers.get("content-type")?.startsWith("application/json")) return respond({ok:false,error:"Requisição inválida."},403);
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return respond({ok:false,error:"Não autenticado."},401);
  if(Number(request.headers.get("content-length")??0)>4096)return respond({ok:false,error:"Requisição muito grande."},413);
  const raw=await request.text();
  if(raw.length>4096)return respond({ok:false,error:"Requisição muito grande."},413);
  let body:Record<string,unknown>;
  try {body=JSON.parse(raw);if(!body||typeof body!=="object")throw new Error();}
  catch{return respond({ok:false,error:"Requisição inválida."},400);}
  const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
  if(typeof body.dashboardId!=="string"||!uuid.test(body.dashboardId)||typeof body.pixelId!=="string"||!uuid.test(body.pixelId)||typeof body.url!=="string")return respond({ok:false,error:"Selecione o dashboard, o Pixel e a URL."},400);
  const {activeDashboardId}=await resolveActiveDashboard(supabase,body.dashboardId);
  if(activeDashboardId!==body.dashboardId)return respond({ok:false,error:"Dashboard inválido."},404);
  const {data:pixel,error}=await supabase.from("pixels_config")
    .select("id,pixel_id,status,delivery_method,ic_enabled,ic_rule_type,ic_button_text")
    .eq("id",body.pixelId).eq("dashboard_id",activeDashboardId).eq("user_id",user.id).eq("platform","meta").maybeSingle();
  if(error||!pixel)return respond({ok:false,error:"Pixel Meta não encontrado neste dashboard."},404);
  let url:URL;
  try{url=diagnosticUrl(publicPageUrl(body.url.trim()));}catch{return respond({ok:false,error:"Informe uma URL HTTPS pública válida, sem credenciais."},400);}
  if(!rateAllowed(user.id))return respond({ok:false,error:"Limite temporário de diagnósticos. Aguarde um minuto."},429);
  try{
    const page=await fetchPublicPage(url.href);
    const result=diagnosePage({...page,pixel,origins:[requestOrigin,"https://rrbfyutm.vercel.app"]});
    return respond({ok:true,result});
  }catch(e){
    const detail=e instanceof Error?e.message:"";
    // Only return our own bounded messages, not network errors or remote response data.
    const known=/^(?:Tempo limite|Página muito grande|A página |Destino não público|Redirecionamento não permitido|Use um domínio|Informe uma URL)/.test(detail);
    return respond({ok:false,error:known?detail:"Não foi possível consultar o HTML público da página. Verifique o domínio, bloqueios e disponibilidade."},422);
  }
}
