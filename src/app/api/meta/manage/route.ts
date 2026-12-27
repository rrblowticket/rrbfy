import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import {
  formatEffectiveStatusPtBr,
  majorToMinorBudget,
  parseMetaCreativeSummary,
  resolveMetaBudgetOwnership,
  type MetaObjectLevel,
} from "@/lib/meta/management";

const GRAPH_VERSION = "v21.0";
const NUMERIC_ID_RE = /^\d{5,32}$/;

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function cleanAccountId(raw: string): string {
  return raw.trim().replace(/^act_/, "");
}

function isObjectLevel(v: unknown): v is MetaObjectLevel {
  return v === "campaign" || v === "adset" || v === "ad";
}

function sanitizeMetaError(raw: unknown): { code: string; message: string } {
  const errObj =
    raw && typeof raw === "object" && "error" in raw
      ? ((raw as { error?: Record<string, unknown> }).error ?? {})
      : {};
  const code = errObj.code !== undefined ? String(errObj.code) : "meta_error";
  const numCode = Number(errObj.code);
  if (numCode === 190) {
    return { code, message: "Token da Meta expirado ou inválido. Reconecte a conta em Integrações." };
  }
  if (numCode === 10 || numCode === 200 || numCode === 294) {
    return {
      code,
      message: "Sem permissão na Meta para alterar este objeto. Verifique as permissões do perfil (ads_management).",
    };
  }
  if (numCode === 100) {
    return {
      code,
      message: "Valor ou parâmetro recusado pela Meta. Verifique o orçamento mínimo permitido para a conta.",
    };
  }
  if (numCode === 17 || numCode === 613 || numCode === 80004) {
    return {
      code,
      message: "Limite de requisições da Meta atingido. Aguarde alguns instantes e tente novamente.",
    };
  }
  const msg = typeof errObj.error_user_msg === "string" && errObj.error_user_msg.trim()
    ? errObj.error_user_msg.trim().slice(0, 180)
    : "A Meta não confirmou a operação. Nenhuma alteração foi aplicada.";
  return { code, message: msg };
}

async function resolveScopedMetaAccount(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  dashboardId: string,
  rawAccountId: string,
): Promise<{
  accountId: string;
  accountName: string;
  accessToken: string;
} | null> {
  const accId = cleanAccountId(rawAccountId);
  if (!NUMERIC_ID_RE.test(accId)) return null;

  const { data } = await supabase
    .from("ad_accounts")
    .select("account_id,name,access_token,status")
    .eq("user_id", userId)
    .eq("dashboard_id", dashboardId)
    .eq("platform", "meta")
    .eq("account_id", accId)
    .maybeSingle();

  if (!data || data.status === "inactive" || !data.access_token) return null;
  return {
    accountId: String(data.account_id),
    accountName: String(data.name ?? data.account_id),
    accessToken: String(data.access_token),
  };
}

async function graphGetJson(url: URL, token: string) {
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

async function fetchAccountCurrency(accountId: string, token: string): Promise<string> {
  try {
    const u = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/act_${accountId}`);
    u.searchParams.set("fields", "currency");
    const r = await graphGetJson(u, token);
    if (r.ok && typeof r.json.currency === "string" && r.json.currency.trim()) {
      return r.json.currency.trim().toUpperCase();
    }
  } catch {
    // Fallback to BRL display if account metadata is temporarily unreachable.
  }
  return "BRL";
}

async function writeAuditLogSafe(
  supabase: Awaited<ReturnType<typeof createClient>>,
  row: {
    user_id: string;
    dashboard_id: string;
    ad_account_id: string;
    object_type: MetaObjectLevel;
    object_id: string;
    object_name: string | null;
    action: "update_budget" | "update_status";
    previous_state: Record<string, unknown>;
    new_state: Record<string, unknown>;
    result_status: "success" | "rejected" | "error";
    error_code?: string | null;
  },
) {
  try {
    await supabase.from("meta_management_audit_logs").insert({
      ...row,
      error_code: row.error_code ?? null,
    });
  } catch {
    // Non-blocking when migration 013 hasn't been applied in staging yet.
  }
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const url = new URL(request.url);
  const requestedDash = url.searchParams.get("dashboardId")?.trim() || null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return reply({ ok: false, error: "Dashboard inválido." }, 404);
  }

  const action = url.searchParams.get("action") ?? "inspect";
  const accountIdParam = url.searchParams.get("accountId") ?? "";
  const objectId = (url.searchParams.get("objectId") ?? "").trim();
  const objectTypeRaw = url.searchParams.get("objectType") ?? "campaign";

  if (!NUMERIC_ID_RE.test(objectId)) {
    return reply({ ok: false, error: "ID de objeto Meta inválido." }, 400);
  }
  if (!isObjectLevel(objectTypeRaw)) {
    return reply({ ok: false, error: "Tipo de objeto Meta inválido." }, 400);
  }

  const scoped = await resolveScopedMetaAccount(supabase, user.id, dashboardId, accountIdParam);
  if (!scoped) {
    return reply({ ok: false, error: "Conta Meta indisponível ou desconectada neste dashboard." }, 404);
  }

  // On-demand creative loading (hidden by default on mobile to save data!)
  if (action === "creative") {
    try {
      const adUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
      adUrl.searchParams.set(
        "fields",
        "id,name,account_id,creative{id,name,title,body,thumbnail_url,image_url,video_id,object_story_spec}",
      );
      const adRes = await graphGetJson(adUrl, scoped.accessToken);
      if (!adRes.ok) {
        const err = sanitizeMetaError(adRes.json);
        return reply({ ok: false, error: err.message, code: err.code }, 502);
      }
      const ownerAcc = cleanAccountId(String(adRes.json.account_id ?? ""));
      if (ownerAcc && ownerAcc !== scoped.accountId) {
        return reply({ ok: false, error: "Este anúncio não pertence à conta selecionada." }, 403);
      }

      const rawCreative = (adRes.json.creative ?? null) as Record<string, unknown> | null;
      const summary = parseMetaCreativeSummary(objectId, rawCreative);

      // Optional video source lookup only when requested on a video ad
      const videoSpec = (rawCreative?.object_story_spec as Record<string, unknown> | undefined)
        ?.video_data as Record<string, unknown> | undefined;
      const videoId =
        (typeof videoSpec?.video_id === "string" && videoSpec.video_id) ||
        (typeof rawCreative?.video_id === "string" && rawCreative.video_id) ||
        null;
      if (videoId && NUMERIC_ID_RE.test(videoId)) {
        try {
          const vidUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${videoId}`);
          vidUrl.searchParams.set("fields", "source,picture");
          const vidRes = await graphGetJson(vidUrl, scoped.accessToken);
          if (vidRes.ok && typeof vidRes.json.source === "string") {
            summary.videoUrl = vidRes.json.source;
          }
          if (vidRes.ok && !summary.thumbnailUrl && typeof vidRes.json.picture === "string") {
            summary.thumbnailUrl = vidRes.json.picture;
          }
        } catch {
          // Keep thumbnail fallback cleanly
        }
      }

      return reply({ ok: true, creative: summary });
    } catch {
      return reply({ ok: false, error: "Falha de conexão ao carregar o criativo na Meta." }, 502);
    }
  }

  // Live budget + effective status inspection (CBO vs ABO detection)
  try {
    const currency = await fetchAccountCurrency(scoped.accountId, scoped.accessToken);
    const fields =
      objectTypeRaw === "campaign"
        ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget"
        : objectTypeRaw === "adset"
          ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget,campaign_id"
          : "id,name,account_id,status,effective_status,campaign_id,adset_id";

    const objUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
    objUrl.searchParams.set("fields", fields);
    const objRes = await graphGetJson(objUrl, scoped.accessToken);
    if (!objRes.ok) {
      const err = sanitizeMetaError(objRes.json);
      return reply({ ok: false, error: err.message, code: err.code }, 502);
    }

    const ownerAcc = cleanAccountId(String(objRes.json.account_id ?? ""));
    if (ownerAcc && ownerAcc !== scoped.accountId) {
      return reply({ ok: false, error: "Este objeto não pertence à conta selecionada." }, 403);
    }

    let parentCampaign: {
      id: string;
      name: string;
      dailyBudget?: string | number | null;
      lifetimeBudget?: string | number | null;
    } | null = null;

    if (objectTypeRaw === "adset" && typeof objRes.json.campaign_id === "string") {
      const cUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objRes.json.campaign_id}`);
      cUrl.searchParams.set("fields", "id,name,daily_budget,lifetime_budget");
      const cRes = await graphGetJson(cUrl, scoped.accessToken);
      if (cRes.ok) {
        parentCampaign = {
          id: String(cRes.json.id ?? objRes.json.campaign_id),
          name: String(cRes.json.name ?? ""),
          dailyBudget: (cRes.json.daily_budget as string | number | undefined) ?? null,
          lifetimeBudget: (cRes.json.lifetime_budget as string | number | undefined) ?? null,
        };
      }
    }

    const inspection = resolveMetaBudgetOwnership({
      objectType: objectTypeRaw,
      objectId: String(objRes.json.id ?? objectId),
      objectName: String(objRes.json.name ?? objectId),
      accountId: scoped.accountId,
      currency,
      configuredStatus: String(objRes.json.status ?? ""),
      effectiveStatus: String(objRes.json.effective_status ?? ""),
      dailyBudget: (objRes.json.daily_budget as string | number | undefined) ?? null,
      lifetimeBudget: (objRes.json.lifetime_budget as string | number | undefined) ?? null,
      parentCampaign,
    });

    const effInfo = formatEffectiveStatusPtBr(
      inspection.effectiveStatus,
      inspection.configuredStatus,
    );

    return reply({
      ok: true,
      accountName: scoped.accountName,
      inspection,
      statusInfo: effInfo,
    });
  } catch {
    return reply({ ok: false, error: "Falha de conexão ao consultar a Meta." }, 502);
  }
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reply({ ok: false, error: "Origem da solicitação inválida." }, 403);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") {
    return reply({ ok: false, error: "Corpo da solicitação inválido." }, 400);
  }

  if (raw.confirm !== true) {
    return reply({ ok: false, error: "Confirmação explícita obrigatória." }, 400);
  }

  const action = String(raw.action ?? "");
  const requestedDash = typeof raw.dashboardId === "string" ? raw.dashboardId.trim() : null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return reply({ ok: false, error: "Dashboard inválido." }, 404);
  }

  const objectId = typeof raw.objectId === "string" ? raw.objectId.trim() : "";
  const objectType = raw.objectType;
  const accountIdParam = typeof raw.accountId === "string" ? raw.accountId : "";

  if (!NUMERIC_ID_RE.test(objectId) || !isObjectLevel(objectType)) {
    return reply({ ok: false, error: "Objeto Meta inválido." }, 400);
  }

  const scoped = await resolveScopedMetaAccount(supabase, user.id, dashboardId, accountIdParam);
  if (!scoped) {
    return reply({ ok: false, error: "Conta Meta indisponível ou sem permissão neste dashboard." }, 404);
  }

  if (action === "update_budget") {
    if (objectType === "ad") {
      return reply({ ok: false, error: "Não é possível alterar orçamento no nível de anúncio." }, 400);
    }
    const newBudgetMajor = Number(raw.newBudgetMajor);
    if (!Number.isFinite(newBudgetMajor) || newBudgetMajor <= 0 || newBudgetMajor > 10_000_000) {
      return reply({ ok: false, error: "Informe um valor de orçamento válido." }, 400);
    }

    // Re-inspect live object BEFORE updating to guarantee CBO/ABO strategy & ownership match!
    const currency = await fetchAccountCurrency(scoped.accountId, scoped.accessToken);
    const fields =
      objectType === "campaign"
        ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget"
        : "id,name,account_id,status,effective_status,daily_budget,lifetime_budget,campaign_id";
    const inspectUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
    inspectUrl.searchParams.set("fields", fields);
    const liveRes = await graphGetJson(inspectUrl, scoped.accessToken);
    if (!liveRes.ok) {
      const err = sanitizeMetaError(liveRes.json);
      return reply({ ok: false, error: err.message, code: err.code }, 502);
    }
    const ownerAcc = cleanAccountId(String(liveRes.json.account_id ?? ""));
    if (ownerAcc && ownerAcc !== scoped.accountId) {
      return reply({ ok: false, error: "Este objeto não pertence à conta selecionada." }, 403);
    }

    let parentCampaign: {
      id: string;
      name: string;
      dailyBudget?: string | number | null;
      lifetimeBudget?: string | number | null;
    } | null = null;
    if (objectType === "adset" && typeof liveRes.json.campaign_id === "string") {
      const cUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${liveRes.json.campaign_id}`);
      cUrl.searchParams.set("fields", "id,name,daily_budget,lifetime_budget");
      const cRes = await graphGetJson(cUrl, scoped.accessToken);
      if (cRes.ok) {
        parentCampaign = {
          id: String(cRes.json.id ?? liveRes.json.campaign_id),
          name: String(cRes.json.name ?? ""),
          dailyBudget: (cRes.json.daily_budget as string | number | undefined) ?? null,
          lifetimeBudget: (cRes.json.lifetime_budget as string | number | undefined) ?? null,
        };
      }
    }

    const inspection = resolveMetaBudgetOwnership({
      objectType,
      objectId,
      objectName: String(liveRes.json.name ?? objectId),
      accountId: scoped.accountId,
      currency,
      configuredStatus: String(liveRes.json.status ?? ""),
      effectiveStatus: String(liveRes.json.effective_status ?? ""),
      dailyBudget: (liveRes.json.daily_budget as string | number | undefined) ?? null,
      lifetimeBudget: (liveRes.json.lifetime_budget as string | number | undefined) ?? null,
      parentCampaign,
    });

    if (!inspection.editable || !inspection.budgetPeriod) {
      return reply(
        { ok: false, error: inspection.reason ?? "Edição de orçamento indisponível neste nível." },
        409,
      );
    }

    const fieldKey = inspection.budgetPeriod === "daily" ? "daily_budget" : "lifetime_budget";
    const newMinor = majorToMinorBudget(newBudgetMajor, currency);
    if (newMinor <= 0) {
      return reply({ ok: false, error: "Valor de orçamento inválido." }, 400);
    }

    const updateBody = new URLSearchParams({ [fieldKey]: String(newMinor) });
    const updateRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${scoped.accessToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: updateBody.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const updateJson = (await updateRes.json().catch(() => ({}))) as Record<string, unknown>;

    if (!updateRes.ok || updateJson.success === false) {
      const err = sanitizeMetaError(updateJson);
      await writeAuditLogSafe(supabase, {
        user_id: user.id,
        dashboard_id: dashboardId,
        ad_account_id: scoped.accountId,
        object_type: objectType,
        object_id: objectId,
        object_name: inspection.objectName,
        action: "update_budget",
        previous_state: {
          strategy: inspection.strategy,
          budgetPeriod: inspection.budgetPeriod,
          budgetMajor: inspection.currentBudgetMajor,
          currency,
        },
        new_state: { budgetMajor: newBudgetMajor, currency },
        result_status: "rejected",
        error_code: err.code,
      });
      return reply({ ok: false, error: err.message, code: err.code }, 502);
    }

    // Re-read the confirmed value actually persisted on Meta!
    const confirmRes = await graphGetJson(inspectUrl, scoped.accessToken);
    const confirmedInspection = confirmRes.ok
      ? resolveMetaBudgetOwnership({
          objectType,
          objectId,
          objectName: String(confirmRes.json.name ?? inspection.objectName),
          accountId: scoped.accountId,
          currency,
          configuredStatus: String(confirmRes.json.status ?? inspection.configuredStatus),
          effectiveStatus: String(confirmRes.json.effective_status ?? inspection.effectiveStatus),
          dailyBudget: (confirmRes.json.daily_budget as string | number | undefined) ?? null,
          lifetimeBudget: (confirmRes.json.lifetime_budget as string | number | undefined) ?? null,
          parentCampaign,
        })
      : { ...inspection, currentBudgetMajor: newBudgetMajor, currentBudgetMinor: newMinor };

    await writeAuditLogSafe(supabase, {
      user_id: user.id,
      dashboard_id: dashboardId,
      ad_account_id: scoped.accountId,
      object_type: objectType,
      object_id: objectId,
      object_name: inspection.objectName,
      action: "update_budget",
      previous_state: {
        strategy: inspection.strategy,
        budgetPeriod: inspection.budgetPeriod,
        budgetMajor: inspection.currentBudgetMajor,
        currency,
      },
      new_state: {
        strategy: confirmedInspection.strategy,
        budgetPeriod: confirmedInspection.budgetPeriod,
        budgetMajor: confirmedInspection.currentBudgetMajor,
        currency,
      },
      result_status: "success",
    });

    return reply({
      ok: true,
      inspection: confirmedInspection,
      confirmedFromMeta: confirmRes.ok,
    });
  }

  if (action === "update_status") {
    const nextStatus = raw.status;
    if (nextStatus !== "ACTIVE" && nextStatus !== "PAUSED") {
      return reply({ ok: false, error: "Status inválido. Use ACTIVE ou PAUSED." }, 400);
    }

    const inspectUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
    inspectUrl.searchParams.set("fields", "id,name,account_id,status,effective_status");
    const liveRes = await graphGetJson(inspectUrl, scoped.accessToken);
    if (!liveRes.ok) {
      const err = sanitizeMetaError(liveRes.json);
      return reply({ ok: false, error: err.message, code: err.code }, 502);
    }
    const ownerAcc = cleanAccountId(String(liveRes.json.account_id ?? ""));
    if (ownerAcc && ownerAcc !== scoped.accountId) {
      return reply({ ok: false, error: "Este objeto não pertence à conta selecionada." }, 403);
    }

    const prevStatus = String(liveRes.json.status ?? "");
    const prevEffective = String(liveRes.json.effective_status ?? "");
    const objectName = String(liveRes.json.name ?? objectId);

    const updateBody = new URLSearchParams({ status: nextStatus });
    const updateRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${scoped.accessToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: updateBody.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const updateJson = (await updateRes.json().catch(() => ({}))) as Record<string, unknown>;

    if (!updateRes.ok || updateJson.success === false) {
      const err = sanitizeMetaError(updateJson);
      await writeAuditLogSafe(supabase, {
        user_id: user.id,
        dashboard_id: dashboardId,
        ad_account_id: scoped.accountId,
        object_type: objectType,
        object_id: objectId,
        object_name: objectName,
        action: "update_status",
        previous_state: { status: prevStatus, effectiveStatus: prevEffective },
        new_state: { status: nextStatus },
        result_status: "rejected",
        error_code: err.code,
      });
      return reply({ ok: false, error: err.message, code: err.code }, 502);
    }

    const confirmRes = await graphGetJson(inspectUrl, scoped.accessToken);
    const confirmedStatus = confirmRes.ok
      ? String(confirmRes.json.status ?? nextStatus)
      : nextStatus;
    const confirmedEffective = confirmRes.ok
      ? String(confirmRes.json.effective_status ?? nextStatus)
      : nextStatus;

    await writeAuditLogSafe(supabase, {
      user_id: user.id,
      dashboard_id: dashboardId,
      ad_account_id: scoped.accountId,
      object_type: objectType,
      object_id: objectId,
      object_name: objectName,
      action: "update_status",
      previous_state: { status: prevStatus, effectiveStatus: prevEffective },
      new_state: { status: confirmedStatus, effectiveStatus: confirmedEffective },
      result_status: "success",
    });

    return reply({
      ok: true,
      objectId,
      configuredStatus: confirmedStatus,
      effectiveStatus: confirmedEffective,
      statusInfo: formatEffectiveStatusPtBr(confirmedEffective, confirmedStatus),
      confirmedFromMeta: confirmRes.ok,
    });
  }

  return reply({ ok: false, error: "Ação inválida." }, 400);
}
