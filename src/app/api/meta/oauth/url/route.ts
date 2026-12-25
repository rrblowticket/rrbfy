import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { hashOAuthState, newOAuthState } from "@/lib/meta/profile-connection";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Generates the official Facebook OAuth URL so it can be opened directly
 * or copied to a multi-login browser (e.g. Dolphin Anty).
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const appId = (process.env.META_APP_ID ?? "").trim();
  if (!appId) {
    return NextResponse.json({
      ok: false,
      configured: false,
      error: "META_APP_ID não configurado na Vercel. Você pode conectar usando um Token de Sistema ou configurar META_APP_ID e META_APP_SECRET.",
    });
  }

  const reqUrl = new URL(request.url);
  const dashboardId = reqUrl.searchParams.get("dashboardId") ?? "";
  const origin = reqUrl.origin;
  const redirectUri = `${origin}/api/meta/oauth/callback`;
  if (!dashboardId || !isAdminConfigured) return NextResponse.json({ok:false,error:"Dashboard ou serviço indisponível."},{status:400});
  const {data: owned} = await supabase.from("dashboards").select("id").eq("id",dashboardId).eq("user_id",user.id).maybeSingle();
  if (!owned) return NextResponse.json({ok:false,error:"Dashboard inválido."},{status:404});
  const state = newOAuthState();
  const admin = createAdminClient();
  await admin.from("meta_oauth_states").delete().lt("expires_at",new Date().toISOString());
  const {error} = await admin.from("meta_oauth_states").insert({state_hash:hashOAuthState(state),user_id:user.id,dashboard_id:dashboardId,redirect_uri:redirectUri,expires_at:new Date(Date.now()+15*60_000).toISOString()});
  if (error) return NextResponse.json({ok:false,error:"Não foi possível iniciar a autorização segura."},{status:503});

  const oauthUrl = new URL("https://www.facebook.com/v21.0/dialog/oauth");
  oauthUrl.searchParams.set("client_id", appId);
  oauthUrl.searchParams.set("redirect_uri", redirectUri);
  oauthUrl.searchParams.set("state", state);
  oauthUrl.searchParams.set("scope", "ads_read,ads_management,business_management");
  oauthUrl.searchParams.set("response_type", "code");
  oauthUrl.searchParams.set("auth_type", "rerequest");

  return NextResponse.json({ ok: true, configured: true, url: oauthUrl.toString() });
}
