import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { saveVerifiedMetaConnection } from "@/lib/meta/profile-connection";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {data:{user}} = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ok:false,error:"Não autenticado."},{status:401});
  const body = await request.json().catch(()=>({}));
  const dashboard = String(body.dashboard_id ?? "").trim();
  const connection = String(body.profile_connection_id ?? "").trim();
  if (!dashboard) return NextResponse.json({ok:false,error:"Dashboard não informado."},{status:400});
  let query = supabase.from("ad_accounts").select("profile_connection_id,access_token,token_expires_at")
    .eq("user_id",user.id).eq("dashboard_id",dashboard).eq("platform","meta");
  query=connection ? query.eq("profile_connection_id",connection) : query.eq("selected",true);
  const {data: rows,error} = await query;
  const row=rows?.[0];
  if (error || !row?.profile_connection_id || !row.access_token || rows?.some(r=>r.profile_connection_id!==row.profile_connection_id || r.access_token!==row.access_token))
    return NextResponse.json({ok:false,error:"Selecione um perfil conectado ou reconecte-o."},{status:400});
  try {
    const result=await saveVerifiedMetaConnection(user.id,dashboard,row.access_token,row.token_expires_at,row.profile_connection_id);
    return NextResponse.json({ok:true,...result,added:0,updated:result.count});
  } catch (e) { return NextResponse.json({ok:false,error:e instanceof Error ? e.message : "Atualização indisponível."},{status:400}); }
}
