import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { discoverMetaAdAccounts } from "@/lib/meta/ad-status";

function htmlPage(title: string, message: string, ok: boolean) {
  return new NextResponse(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title>
    <style>body{background:#0B0F19;color:#F9FAFB;font-family:Inter,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}
    .card{background:#111827;border:1px solid #2A3441;border-radius:14px;max-width:420px;padding:28px;text-align:center}
    h1{font-size:18px;margin:0 0 8px;color:${ok ? "#21FFA2" : "#EF4444"}}p{font-size:14px;color:#9CA3AF;line-height:1.5}
    a{display:inline-block;margin-top:18px;background:#2563EB;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:500}</style>
    </head><body><div class="card"><h1>${title}</h1><p>${message}</p><a href="/integracoes">Voltar ao rrbfy</a></div></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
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

  let uid = "";
  let dashboardId: string | null = null;
  let ts = 0;
  try {
    const parsed = JSON.parse(
      Buffer.from(stateRaw, "base64url").toString("utf-8"),
    ) as { uid?: string; dashboardId?: string; ts?: number };
    uid = parsed.uid ?? "";
    dashboardId = parsed.dashboardId || null;
    ts = Number(parsed.ts ?? 0);
  } catch {
    return htmlPage("Estado inválido", "Não foi possível validar o retorno OAuth.", false);
  }

  if (!uid) return htmlPage("Usuário inválido", "Sessão OAuth inválida.", false);
  if (!ts || Date.now() - ts > 30 * 60 * 1000) {
    return htmlPage(
      "Link expirado",
      "Este link de conexão expirou (limite de 30 minutos). Gere um novo link no rrbfy.",
      false,
    );
  }

  const redirectUri = `${url.origin}/api/meta/oauth/callback`;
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
      tokenJson.error?.message ?? "Não foi possível obter o token da Meta.",
      false,
    );
  }

  const accessToken = tokenJson.access_token;
  const expiresAt = tokenJson.expires_in
    ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
    : null;

  const discovery = await discoverMetaAdAccounts(accessToken, { timeoutMs: 9000 });
  const me = { name: discovery.profileName ?? undefined };

  const admin = createAdminClient();
  const sessionClient = await createClient();
  const {
    data: { user: sessionUser },
  } = await sessionClient.auth.getUser();

  const list = discovery.accounts;
  let savedCount = 0;
  let lastDbError: string | null = null;

  const trySaveWith = async (
    db: ReturnType<typeof createAdminClient>,
    extId: string,
    name: string,
    status: string,
    businessId: string | null,
    businessName: string | null,
  ) => {
    let existingQuery = db
      .from("ad_accounts")
      .select("id")
      .eq("user_id", uid)
      .eq("platform", "meta")
      .eq("account_id", extId);

    if (dashboardId) {
      existingQuery = existingQuery.eq("dashboard_id", dashboardId);
    }

    const { data: existing } = await existingQuery.maybeSingle();

    if (existing) {
      const updRes = await db
        .from("ad_accounts")
        .update({
          name,
          access_token: accessToken,
          profile_name: me.name ?? null,
          token_expires_at: expiresAt,
          status,
          business_id: businessId,
          business_name: businessName,
        })
        .eq("id", existing.id);
      if (!updRes.error) return null;
      const retry = await db
        .from("ad_accounts")
        .update({
          name,
          access_token: accessToken,
          profile_name: me.name ?? null,
          token_expires_at: expiresAt,
          status,
        })
        .eq("id", existing.id);
      if (!retry.error) return null;
    }

    const insWithBiz = await db.from("ad_accounts").insert({
      user_id: uid,
      platform: "meta",
      account_id: extId,
      name,
      access_token: accessToken,
      profile_name: me.name ?? null,
      dashboard_id: dashboardId,
      token_expires_at: expiresAt,
      selected: false,
      status,
      business_id: businessId,
      business_name: businessName,
    });
    if (!insWithBiz.error) return null;

    const { error: insErr } = await db.from("ad_accounts").insert({
      user_id: uid,
      platform: "meta",
      account_id: extId,
      name,
      access_token: accessToken,
      profile_name: me.name ?? null,
      dashboard_id: dashboardId,
      token_expires_at: expiresAt,
      selected: false,
      status,
    });
    if (!insErr) return null;

    const { error: fallbackErr } = await db.from("ad_accounts").upsert(
      {
        user_id: uid,
        platform: "meta",
        account_id: extId,
        name,
        access_token: accessToken,
        profile_name: me.name ?? null,
        dashboard_id: dashboardId,
        status,
      },
      { onConflict: "user_id,platform,account_id" },
    );
    return fallbackErr?.message ?? null;
  };

  for (const acc of list) {
    const extId = acc.accountId;
    if (!extId) continue;
    const accName = acc.name;
    const accStatus = acc.status;

    let err = await trySaveWith(
      admin,
      extId,
      accName,
      accStatus,
      acc.businessId,
      acc.businessName,
    );
    if (err && sessionUser && sessionUser.id === uid) {
      err = await trySaveWith(
        sessionClient as unknown as ReturnType<typeof createAdminClient>,
        extId,
        accName,
        accStatus,
        acc.businessId,
        acc.businessName,
      );
    }

    if (err) {
      lastDbError = err;
      continue;
    }
    savedCount += 1;
  }

  if (list.length > 0 && savedCount === 0) {
    return htmlPage(
      "Erro ao salvar contas no banco",
      `O Facebook autorizou ${list.length} conta(s), mas não foi possível salvar no Supabase (${lastDbError ?? "erro desconhecido"}). Confira se a variável SUPABASE_SERVICE_ROLE_KEY na Vercel está com a Secret/service_role key do Supabase.`,
      false,
    );
  }

  return htmlPage(
    "Conectado com sucesso!",
    `Perfil ${me.name ?? "Meta"} autorizado com ${savedCount} conta(s) de anúncio salva(s). Você já pode fechar esta aba e voltar para o rrbfy.`,
    true,
  );
}
