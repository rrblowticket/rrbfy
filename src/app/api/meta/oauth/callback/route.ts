import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hashOAuthState, saveVerifiedMetaConnection } from "@/lib/meta/profile-connection";
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c] ?? c));

function htmlPage(title: string, message: string, ok: boolean) {
  return new NextResponse(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>body{background:#0B0F19;color:#F9FAFB;font-family:Inter,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}
    .card{background:#111827;border:1px solid #2A3441;border-radius:14px;max-width:420px;padding:28px;text-align:center}
    h1{font-size:18px;margin:0 0 8px;color:${ok ? "#21FFA2" : "#EF4444"}}p{font-size:14px;color:#9CA3AF;line-height:1.5}
    a{display:inline-block;margin-top:18px;background:#2563EB;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:500}</style>
    </head><body><div class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a href="/integracoes">Voltar ao rrbfy</a></div></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateRaw = url.searchParams.get("state");
  const errorDesc = url.searchParams.get("error_description") ?? url.searchParams.get("error");

  if (errorDesc) {
    return htmlPage("Conexão cancelada ou falhou", errorDesc, false);
  }
  if (!code || !stateRaw) {
    return htmlPage("Parâmetros inválidos", "Código OAuth ausente.", false);
  }

  const appId = (process.env.META_APP_ID ?? "").trim();
  const appSecret = (process.env.META_APP_SECRET ?? "").trim();
  if (!appId || !appSecret || !isAdminConfigured) {
    return htmlPage(
      "Configuração incompleta",
      "META_APP_ID, META_APP_SECRET ou SUPABASE_SERVICE_ROLE_KEY não configurados.",
      false,
    );
  }

  if (!/^[A-Za-z0-9_-]{43}$/.test(stateRaw)) return htmlPage("Estado inválido","Gere outro link de conexão.",false);
  const admin = createAdminClient();
  const redirectUri = `${url.origin}/api/meta/oauth/callback`;
  const {data: state,error: stateError} = await admin.from("meta_oauth_states").delete()
    .eq("state_hash",hashOAuthState(stateRaw)).eq("redirect_uri",redirectUri)
    .gt("expires_at",new Date().toISOString()).select("user_id,dashboard_id").maybeSingle();
  if (stateError || !state) return htmlPage("Link inválido, expirado ou já usado","Gere outro link no RRBFY.",false);
  const session = await createClient();
  const {data:{user}} = await session.auth.getUser();
  if (user && user.id !== state.user_id) return htmlPage("Sessão diferente","Use o perfil RRBFY que iniciou esta conexão.",false);
  const {data: owned} = await admin.from("dashboards").select("id").eq("id",state.dashboard_id).eq("user_id",state.user_id).maybeSingle();
  if (!owned) return htmlPage("Dashboard indisponível","Gere um novo link.",false);

  const tokenUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
  tokenUrl.searchParams.set("client_id", appId);
  tokenUrl.searchParams.set("client_secret", appSecret);
  tokenUrl.searchParams.set("redirect_uri", redirectUri);
  tokenUrl.searchParams.set("code", code);

  const tokenRes = await fetch(tokenUrl.toString(), { cache: "no-store" });
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    return htmlPage(
      "Falha na autorização",
      "Não foi possível obter o token da Meta.",
      false,
    );
  }

  const accessToken = tokenJson.access_token;
  const expiresAt = tokenJson.expires_in
    ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
    : null;

  try {
    const saved = await saveVerifiedMetaConnection(state.user_id,state.dashboard_id,accessToken,expiresAt);
    return htmlPage("Conectado com sucesso!", `Perfil ${saved.profileName ?? "Meta"} autorizado com ${saved.count} conta(s). Volte ao RRBFY e selecione a conta.`,true);
  } catch {
    return htmlPage("Conexão não salva","Não foi possível confirmar o perfil. Gere um novo link e tente novamente.",false);
  }
}
