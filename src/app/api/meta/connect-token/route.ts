import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { saveVerifiedMetaConnection } from "@/lib/meta/profile-connection";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {data:{user}} = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ok:false,error:"Não autenticado."},{status:401});
  const body = await request.json().catch(()=>({}));
  const token = String(body.access_token ?? "").trim();
  const dashboard = String(body.dashboard_id ?? "").trim();
  if (!token || !dashboard) return NextResponse.json({ok:false,error:"Informe o token e o dashboard."},{status:400});
  try {
    const result = await saveVerifiedMetaConnection(user.id,dashboard,token);
    return NextResponse.json({ok:true,...result});
  } catch (e) { return NextResponse.json({ok:false,error:e instanceof Error ? e.message : "Conexão indisponível."},{status:400}); }
}
