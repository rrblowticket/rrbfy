import {
  formatEffectiveStatusPtBr,
  majorToMinorBudget,
  minorToMajorBudget,
  parseMetaCreativeSummary,
  resolveMetaBudgetOwnership,
  type MetaObjectLevel,
} from "./management";

const GRAPH_VERSION = "v21.0";
const NUMERIC_ID_RE = /^\d{5,32}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ScopedMetaAccountRecord = {
  recordId: string;
  externalAccountId: string;
  accountName: string;
  accessToken: string;
};

export type AuditLogInput = {
  user_id: string;
  dashboard_id: string;
  ad_account_id: string;
  ad_account_record_id: string;
  object_type: MetaObjectLevel;
  object_id: string;
  object_name: string | null;
  action: "update_budget" | "update_status";
  previous_state: Record<string, unknown>;
  new_state: Record<string, unknown>;
  result_status: "success" | "rejected" | "error" | "indeterminate";
  error_code?: string | null;
};

export type ManageServiceDeps = {
  userId: string;
  resolveDashboard: (requestedDashboardId: string | null) => Promise<string | null>;
  resolveScopedAccount: (params: {
    userId: string;
    dashboardId: string;
    accountRecordId: string | null;
    externalAccountId: string | null;
  }) => Promise<ScopedMetaAccountRecord | null>;
  writeAuditLog: (entry: AuditLogInput) => Promise<{ ok: boolean; error?: string }>;
  fetchImpl?: typeof fetch;
};

export type ServiceResult = {
  status: number;
  body: Record<string, unknown>;
};

export function cleanMetaAccountId(raw: string): string {
  return raw.trim().replace(/^act_/, "");
}

function isObjectLevel(v: unknown): v is MetaObjectLevel {
  return v === "campaign" || v === "adset" || v === "ad";
}

export function sanitizeMetaError(raw: unknown): { code: string; message: string } {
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
  const msg =
    typeof errObj.error_user_msg === "string" && errObj.error_user_msg.trim()
      ? errObj.error_user_msg.trim().slice(0, 180)
      : "A Meta não confirmou a operação. Nenhuma alteração foi aplicada.";
  return { code, message: msg };
}

async function graphGetJson(fetchFn: typeof fetch, url: URL, token: string) {
  const res = await fetchFn(url.toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

async function fetchOfficialAccountCurrency(
  fetchFn: typeof fetch,
  externalAccountId: string,
  token: string,
): Promise<string | null> {
  try {
    const u = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/act_${externalAccountId}`);
    u.searchParams.set("fields", "currency");
    const r = await graphGetJson(fetchFn, u, token);
    if (r.ok && typeof r.json.currency === "string" && /^[A-Z]{3}$/i.test(r.json.currency.trim())) {
      return r.json.currency.trim().toUpperCase();
    }
  } catch {
    // Return null explicitly — never assume BRL silently!
  }
  return null;
}

function normalizeAccountParams(
  rawAccountRecordId: string | null,
  rawAccountId: string | null,
): { accountRecordId: string | null; externalAccountId: string | null } {
  const rec = rawAccountRecordId?.trim() || null;
  const extRaw = rawAccountId?.trim() || null;

  // Backward-compatible safeguard: if caller passed a UUID in accountId, treat it as internal record ID.
  if (!rec && extRaw && UUID_RE.test(extRaw)) {
    return { accountRecordId: extRaw, externalAccountId: null };
  }
  return {
    accountRecordId: rec && UUID_RE.test(rec) ? rec : null,
    externalAccountId: extRaw ? cleanMetaAccountId(extRaw) : null,
  };
}

function verifyOwnerAccountMatches(
  returnedAccountId: unknown,
  expectedExternalAccountId: string,
): boolean {
  if (returnedAccountId === null || returnedAccountId === undefined) return false;
  const cleaned = cleanMetaAccountId(String(returnedAccountId));
  return NUMERIC_ID_RE.test(cleaned) && cleaned === expectedExternalAccountId;
}

export async function handleMetaManageGet(
  url: URL,
  deps: ManageServiceDeps,
): Promise<ServiceResult> {
  const fetchFn = deps.fetchImpl ?? fetch;
  const requestedDash = url.searchParams.get("dashboardId")?.trim() || null;
  const dashboardId = await deps.resolveDashboard(requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return { status: 404, body: { ok: false, error: "Dashboard inválido." } };
  }

  const action = url.searchParams.get("action") ?? "inspect";
  const objectId = (url.searchParams.get("objectId") ?? url.searchParams.get("adId") ?? "").trim();
  const objectTypeRaw = action === "creative" ? "ad" : (url.searchParams.get("objectType") ?? "campaign");

  if (!NUMERIC_ID_RE.test(objectId)) {
    return { status: 400, body: { ok: false, error: "ID de objeto Meta inválido." } };
  }
  if (!isObjectLevel(objectTypeRaw)) {
    return { status: 400, body: { ok: false, error: "Tipo de objeto Meta inválido." } };
  }

  const { accountRecordId, externalAccountId } = normalizeAccountParams(
    url.searchParams.get("accountRecordId"),
    url.searchParams.get("accountId"),
  );
  if (!accountRecordId && (!externalAccountId || !NUMERIC_ID_RE.test(externalAccountId))) {
    return { status: 400, body: { ok: false, error: "Identificador da conta Meta inválido." } };
  }

  const scoped = await deps.resolveScopedAccount({
    userId: deps.userId,
    dashboardId,
    accountRecordId,
    externalAccountId: externalAccountId && NUMERIC_ID_RE.test(externalAccountId) ? externalAccountId : null,
  });
  if (!scoped) {
    return {
      status: 404,
      body: { ok: false, error: "Conta Meta indisponível ou desconectada neste dashboard." },
    };
  }

  // On-demand creative loading
  if (action === "creative") {
    try {
      const adUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
      adUrl.searchParams.set(
        "fields",
        "id,name,account_id,creative{id,name,title,body,thumbnail_url,image_url,video_id,object_story_spec}",
      );
      const adRes = await graphGetJson(fetchFn, adUrl, scoped.accessToken);
      if (!adRes.ok) {
        const err = sanitizeMetaError(adRes.json);
        return { status: 502, body: { ok: false, error: err.message, code: err.code } };
      }
      if (!verifyOwnerAccountMatches(adRes.json.account_id, scoped.externalAccountId)) {
        return {
          status: 403,
          body: { ok: false, error: "Não foi possível confirmar que este anúncio pertence à conta selecionada." },
        };
      }

      const rawCreative = (adRes.json.creative ?? null) as Record<string, unknown> | null;
      const summary = parseMetaCreativeSummary(objectId, rawCreative);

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
          const vidRes = await graphGetJson(fetchFn, vidUrl, scoped.accessToken);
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

      return { status: 200, body: { ok: true, creative: summary } };
    } catch {
      return { status: 502, body: { ok: false, error: "Falha de conexão ao carregar o criativo na Meta." } };
    }
  }

  // Live inspection (CBO vs ABO, official currency, effective status)
  try {
    const currency = await fetchOfficialAccountCurrency(
      fetchFn,
      scoped.externalAccountId,
      scoped.accessToken,
    );
    if (!currency) {
      return {
        status: 502,
        body: {
          ok: false,
          code: "currency_unavailable",
          error: "Não foi possível confirmar a moeda oficial da conta na Meta. Edição bloqueada por segurança.",
        },
      };
    }

    const fields =
      objectTypeRaw === "campaign"
        ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget"
        : objectTypeRaw === "adset"
          ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget,campaign_id"
          : "id,name,account_id,status,effective_status,campaign_id,adset_id";

    const objUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
    objUrl.searchParams.set("fields", fields);
    const objRes = await graphGetJson(fetchFn, objUrl, scoped.accessToken);
    if (!objRes.ok) {
      const err = sanitizeMetaError(objRes.json);
      return { status: 502, body: { ok: false, error: err.message, code: err.code } };
    }

    if (!verifyOwnerAccountMatches(objRes.json.account_id, scoped.externalAccountId)) {
      return {
        status: 403,
        body: { ok: false, error: "Não foi possível confirmar que este objeto pertence à conta selecionada." },
      };
    }

    let parentCampaign: {
      id: string;
      name: string;
      dailyBudget?: string | number | null;
      lifetimeBudget?: string | number | null;
    } | null = null;
    let parentLookupFailed = false;

    if (objectTypeRaw === "adset") {
      if (typeof objRes.json.campaign_id !== "string" || !NUMERIC_ID_RE.test(objRes.json.campaign_id)) {
        parentLookupFailed = true;
      } else {
        const cUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objRes.json.campaign_id}`);
        cUrl.searchParams.set("fields", "id,name,daily_budget,lifetime_budget");
        const cRes = await graphGetJson(fetchFn, cUrl, scoped.accessToken);
        if (!cRes.ok) {
          parentLookupFailed = true;
        } else {
          parentCampaign = {
            id: String(cRes.json.id ?? objRes.json.campaign_id),
            name: String(cRes.json.name ?? ""),
            dailyBudget: (cRes.json.daily_budget as string | number | undefined) ?? null,
            lifetimeBudget: (cRes.json.lifetime_budget as string | number | undefined) ?? null,
          };
        }
      }
    }

    const inspection = resolveMetaBudgetOwnership({
      objectType: objectTypeRaw,
      objectId: String(objRes.json.id ?? objectId),
      objectName: String(objRes.json.name ?? objectId),
      accountId: scoped.externalAccountId,
      currency,
      configuredStatus: String(objRes.json.status ?? ""),
      effectiveStatus: String(objRes.json.effective_status ?? ""),
      dailyBudget: (objRes.json.daily_budget as string | number | undefined) ?? null,
      lifetimeBudget: (objRes.json.lifetime_budget as string | number | undefined) ?? null,
      parentCampaign,
    });

    if (parentLookupFailed) {
      inspection.strategy = "unknown";
      inspection.editable = false;
      inspection.reason =
        "Não foi possível consultar a campanha superior na Meta para confirmar CBO/ABO. Edição bloqueada por segurança.";
    }

    return {
      status: 200,
      body: {
        ok: true,
        accountName: scoped.accountName,
        accountRecordId: scoped.recordId,
        externalAccountId: scoped.externalAccountId,
        inspection,
        statusInfo: formatEffectiveStatusPtBr(inspection.effectiveStatus, inspection.configuredStatus),
      },
    };
  } catch {
    return { status: 502, body: { ok: false, error: "Falha de conexão ao consultar a Meta." } };
  }
}

export async function handleMetaManagePost(
  raw: Record<string, unknown>,
  deps: ManageServiceDeps,
): Promise<ServiceResult> {
  const fetchFn = deps.fetchImpl ?? fetch;

  if (raw.confirm !== true) {
    return { status: 400, body: { ok: false, error: "Confirmação explícita obrigatória." } };
  }

  const action = String(raw.action ?? "");
  const requestedDash = typeof raw.dashboardId === "string" ? raw.dashboardId.trim() : null;
  const dashboardId = await deps.resolveDashboard(requestedDash);
  if (!dashboardId || (requestedDash && dashboardId !== requestedDash)) {
    return { status: 404, body: { ok: false, error: "Dashboard inválido." } };
  }

  const objectId = typeof raw.objectId === "string" ? raw.objectId.trim() : "";
  const objectType = raw.objectType;
  if (!NUMERIC_ID_RE.test(objectId) || !isObjectLevel(objectType)) {
    return { status: 400, body: { ok: false, error: "Objeto Meta inválido." } };
  }

  const { accountRecordId, externalAccountId } = normalizeAccountParams(
    typeof raw.accountRecordId === "string" ? raw.accountRecordId : null,
    typeof raw.accountId === "string" ? raw.accountId : null,
  );
  if (!accountRecordId && (!externalAccountId || !NUMERIC_ID_RE.test(externalAccountId))) {
    return { status: 400, body: { ok: false, error: "Identificador da conta Meta inválido." } };
  }

  const scoped = await deps.resolveScopedAccount({
    userId: deps.userId,
    dashboardId,
    accountRecordId,
    externalAccountId: externalAccountId && NUMERIC_ID_RE.test(externalAccountId) ? externalAccountId : null,
  });
  if (!scoped) {
    return {
      status: 404,
      body: { ok: false, error: "Conta Meta indisponível ou sem permissão neste dashboard." },
    };
  }

  if (action === "update_budget") {
    if (objectType === "ad") {
      return { status: 400, body: { ok: false, error: "Não é possível alterar orçamento no nível de anúncio." } };
    }
    const newBudgetMajor = Number(raw.newBudgetMajor);
    if (!Number.isFinite(newBudgetMajor) || newBudgetMajor <= 0 || newBudgetMajor > 10_000_000) {
      return { status: 400, body: { ok: false, error: "Informe um valor de orçamento válido." } };
    }

    const expectedStrategy =
      raw.expectedStrategy === "CBO" || raw.expectedStrategy === "ABO"
        ? raw.expectedStrategy
        : null;
    const expectedPeriod =
      raw.expectedPeriod === "daily" || raw.expectedPeriod === "lifetime"
        ? raw.expectedPeriod
        : null;
    const expectedCurrency =
      typeof raw.expectedCurrency === "string" && /^[A-Z]{3}$/i.test(raw.expectedCurrency.trim())
        ? raw.expectedCurrency.trim().toUpperCase()
        : null;
    const expectedPrev = Number(raw.expectedPreviousBudgetMajor);
    const hasValidExpectedPrev =
      raw.expectedPreviousBudgetMajor !== undefined &&
      raw.expectedPreviousBudgetMajor !== null &&
      raw.expectedPreviousBudgetMajor !== "" &&
      Number.isFinite(expectedPrev) &&
      expectedPrev > 0;

    if (!expectedStrategy || !expectedPeriod || !expectedCurrency || !hasValidExpectedPrev) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "missing_confirmation_context",
          error:
            "Confirmação incompleta: estratégia (CBO/ABO), período (diário/vitalício), moeda e orçamento anterior são obrigatórios. Consulte o objeto novamente.",
        },
      };
    }

    const currency = await fetchOfficialAccountCurrency(
      fetchFn,
      scoped.externalAccountId,
      scoped.accessToken,
    );
    if (!currency) {
      return {
        status: 502,
        body: {
          ok: false,
          code: "currency_unavailable",
          error: "Não foi possível confirmar a moeda oficial da conta na Meta. Operação cancelada por segurança.",
        },
      };
    }

    const fields =
      objectType === "campaign"
        ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget"
        : "id,name,account_id,status,effective_status,daily_budget,lifetime_budget,campaign_id";
    const inspectUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
    inspectUrl.searchParams.set("fields", fields);
    const liveRes = await graphGetJson(fetchFn, inspectUrl, scoped.accessToken);
    if (!liveRes.ok) {
      const err = sanitizeMetaError(liveRes.json);
      return { status: 502, body: { ok: false, error: err.message, code: err.code } };
    }
    if (!verifyOwnerAccountMatches(liveRes.json.account_id, scoped.externalAccountId)) {
      return {
        status: 403,
        body: { ok: false, error: "Não foi possível confirmar que este objeto pertence à conta selecionada." },
      };
    }

    let parentCampaign: {
      id: string;
      name: string;
      dailyBudget?: string | number | null;
      lifetimeBudget?: string | number | null;
    } | null = null;
    if (objectType === "adset") {
      if (typeof liveRes.json.campaign_id !== "string" || !NUMERIC_ID_RE.test(liveRes.json.campaign_id)) {
        return {
          status: 502,
          body: {
            ok: false,
            code: "parent_campaign_unavailable",
            error: "Não foi possível identificar a campanha superior para validar CBO/ABO. Operação cancelada.",
          },
        };
      }
      const cUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${liveRes.json.campaign_id}`);
      cUrl.searchParams.set("fields", "id,name,daily_budget,lifetime_budget");
      const cRes = await graphGetJson(fetchFn, cUrl, scoped.accessToken);
      if (!cRes.ok) {
        return {
          status: 502,
          body: {
            ok: false,
            code: "parent_campaign_unavailable",
            error: "Falha ao consultar a campanha superior na Meta para validar CBO/ABO. Operação cancelada.",
          },
        };
      }
      parentCampaign = {
        id: String(cRes.json.id ?? liveRes.json.campaign_id),
        name: String(cRes.json.name ?? ""),
        dailyBudget: (cRes.json.daily_budget as string | number | undefined) ?? null,
        lifetimeBudget: (cRes.json.lifetime_budget as string | number | undefined) ?? null,
      };
    }

    const inspection = resolveMetaBudgetOwnership({
      objectType,
      objectId,
      objectName: String(liveRes.json.name ?? objectId),
      accountId: scoped.externalAccountId,
      currency,
      configuredStatus: String(liveRes.json.status ?? ""),
      effectiveStatus: String(liveRes.json.effective_status ?? ""),
      dailyBudget: (liveRes.json.daily_budget as string | number | undefined) ?? null,
      lifetimeBudget: (liveRes.json.lifetime_budget as string | number | undefined) ?? null,
      parentCampaign,
    });

    if (!inspection.editable || !inspection.budgetPeriod) {
      return {
        status: 409,
        body: { ok: false, error: inspection.reason ?? "Edição de orçamento indisponível neste nível." },
      };
    }

    // Strict drift validation against what the user reviewed before confirming!
    if (
      expectedStrategy !== inspection.strategy ||
      expectedPeriod !== inspection.budgetPeriod ||
      expectedCurrency !== inspection.currency ||
      inspection.currentBudgetMajor === null ||
      Math.abs(expectedPrev - inspection.currentBudgetMajor) > 0.009
    ) {
      return {
        status: 409,
        body: {
          ok: false,
          code: "state_changed",
          error:
            "As informações de orçamento mudaram na Meta desde a abertura do painel. Revise os valores atualizados e confirme novamente.",
          inspection,
        },
      };
    }

    const fieldKey = inspection.budgetPeriod === "daily" ? "daily_budget" : "lifetime_budget";
    const newMinor = majorToMinorBudget(newBudgetMajor, currency);
    if (newMinor <= 0) {
      return { status: 400, body: { ok: false, error: "Valor de orçamento inválido." } };
    }

    const updateBody = new URLSearchParams({ [fieldKey]: String(newMinor) });
    let updateRes: Response;
    try {
      updateRes = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${scoped.accessToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: updateBody.toString(),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      const audit = await deps.writeAuditLog({
        user_id: deps.userId,
        dashboard_id: dashboardId,
        ad_account_id: scoped.externalAccountId,
        ad_account_record_id: scoped.recordId,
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
        new_state: { requestedBudgetMajor: newBudgetMajor, currency },
        result_status: "indeterminate",
        error_code: "network_or_timeout",
      });
      return {
        status: 202,
        body: {
          ok: false,
          outcome: "indeterminate",
          confirmedFromMeta: false,
          requireRefresh: true,
          code: "network_or_timeout",
          error:
            "Timeout ou falha de conexão durante o envio à Meta. Não é possível saber se o orçamento foi alterado. Faça uma nova consulta antes de tentar novamente.",
          auditLogged: audit.ok,
          auditWarning: audit.ok ? null : audit.error,
        },
      };
    }
    const updateJson = (await updateRes.json().catch(() => ({}))) as Record<string, unknown>;

    if (!updateRes.ok || updateJson.success === false) {
      const err = sanitizeMetaError(updateJson);
      const audit = await deps.writeAuditLog({
        user_id: deps.userId,
        dashboard_id: dashboardId,
        ad_account_id: scoped.externalAccountId,
        ad_account_record_id: scoped.recordId,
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
      return {
        status: 502,
        body: {
          ok: false,
          error: err.message,
          code: err.code,
          auditLogged: audit.ok,
          auditWarning: audit.ok ? null : audit.error,
        },
      };
    }

    // Mandatory post-write verification read from Meta — NEVER fake confirmation!
    let confirmRes: { ok: boolean; status: number; json: Record<string, unknown> } | null = null;
    try {
      confirmRes = await graphGetJson(fetchFn, inspectUrl, scoped.accessToken);
    } catch {
      confirmRes = null;
    }

    const confirmedMinor =
      confirmRes?.ok
        ? Number(confirmRes.json[fieldKey] ?? NaN)
        : NaN;
    const verifiedMatch =
      Boolean(confirmRes?.ok) &&
      Number.isFinite(confirmedMinor) &&
      Math.abs(confirmedMinor - newMinor) <= 1;

    if (!verifiedMatch || !confirmRes?.ok) {
      const readBackMajor = Number.isFinite(confirmedMinor)
        ? minorToMajorBudget(confirmedMinor, currency)
        : null;
      const audit = await deps.writeAuditLog({
        user_id: deps.userId,
        dashboard_id: dashboardId,
        ad_account_id: scoped.externalAccountId,
        ad_account_record_id: scoped.recordId,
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
          requestedBudgetMajor: newBudgetMajor,
          observedBudgetMajor: readBackMajor,
          currency,
        },
        result_status: "indeterminate",
        error_code: "confirmation_unavailable",
      });
      return {
        status: 202,
        body: {
          ok: false,
          outcome: "indeterminate",
          confirmedFromMeta: false,
          code: "confirmation_unavailable",
          error:
            "A solicitação foi enviada à Meta, mas não foi possível confirmar o novo valor registrado. Atualize a consulta antes de tentar novamente — não repita a operação automaticamente.",
          auditLogged: audit.ok,
          auditWarning: audit.ok ? null : audit.error,
        },
      };
    }

    const confirmedInspection = resolveMetaBudgetOwnership({
      objectType,
      objectId,
      objectName: String(confirmRes.json.name ?? inspection.objectName),
      accountId: scoped.externalAccountId,
      currency,
      configuredStatus: String(confirmRes.json.status ?? inspection.configuredStatus),
      effectiveStatus: String(confirmRes.json.effective_status ?? inspection.effectiveStatus),
      dailyBudget: (confirmRes.json.daily_budget as string | number | undefined) ?? null,
      lifetimeBudget: (confirmRes.json.lifetime_budget as string | number | undefined) ?? null,
      parentCampaign,
    });

    const audit = await deps.writeAuditLog({
      user_id: deps.userId,
      dashboard_id: dashboardId,
      ad_account_id: scoped.externalAccountId,
      ad_account_record_id: scoped.recordId,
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

    return {
      status: 200,
      body: {
        ok: true,
        outcome: "confirmed",
        inspection: confirmedInspection,
        confirmedFromMeta: true,
        auditLogged: audit.ok,
        auditWarning: audit.ok ? null : audit.error,
      },
    };
  }

  if (action === "update_status") {
    const requestedStatus = raw.status;
    if (requestedStatus !== "ACTIVE" && requestedStatus !== "PAUSED") {
      return { status: 400, body: { ok: false, error: "Status inválido. Use ACTIVE ou PAUSED." } };
    }

    const inspectUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`);
    inspectUrl.searchParams.set("fields", "id,name,account_id,status,effective_status");
    const liveRes = await graphGetJson(fetchFn, inspectUrl, scoped.accessToken);
    if (!liveRes.ok) {
      const err = sanitizeMetaError(liveRes.json);
      return { status: 502, body: { ok: false, error: err.message, code: err.code } };
    }
    if (!verifyOwnerAccountMatches(liveRes.json.account_id, scoped.externalAccountId)) {
      return {
        status: 403,
        body: { ok: false, error: "Não foi possível confirmar que este objeto pertence à conta selecionada." },
      };
    }

    const prevStatus = String(liveRes.json.status ?? "");
    const prevEffective = String(liveRes.json.effective_status ?? "");
    const objectName = String(liveRes.json.name ?? objectId);

    const updateBody = new URLSearchParams({ status: requestedStatus });
    let updateRes: Response;
    try {
      updateRes = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${objectId}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${scoped.accessToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: updateBody.toString(),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      const audit = await deps.writeAuditLog({
        user_id: deps.userId,
        dashboard_id: dashboardId,
        ad_account_id: scoped.externalAccountId,
        ad_account_record_id: scoped.recordId,
        object_type: objectType,
        object_id: objectId,
        object_name: objectName,
        action: "update_status",
        previous_state: { status: prevStatus, effectiveStatus: prevEffective },
        new_state: { requestedStatus },
        result_status: "indeterminate",
        error_code: "network_or_timeout",
      });
      return {
        status: 202,
        body: {
          ok: false,
          outcome: "indeterminate",
          confirmedFromMeta: false,
          requireRefresh: true,
          code: "network_or_timeout",
          error:
            "Timeout ou falha de conexão durante o envio à Meta. Não é possível saber se o status foi alterado. Faça uma nova consulta antes de tentar novamente.",
          auditLogged: audit.ok,
          auditWarning: audit.ok ? null : audit.error,
        },
      };
    }
    const updateJson = (await updateRes.json().catch(() => ({}))) as Record<string, unknown>;

    if (!updateRes.ok || updateJson.success === false) {
      const err = sanitizeMetaError(updateJson);
      const audit = await deps.writeAuditLog({
        user_id: deps.userId,
        dashboard_id: dashboardId,
        ad_account_id: scoped.externalAccountId,
        ad_account_record_id: scoped.recordId,
        object_type: objectType,
        object_id: objectId,
        object_name: objectName,
        action: "update_status",
        previous_state: { status: prevStatus, effectiveStatus: prevEffective },
        new_state: { status: requestedStatus },
        result_status: "rejected",
        error_code: err.code,
      });
      return {
        status: 502,
        body: {
          ok: false,
          error: err.message,
          code: err.code,
          auditLogged: audit.ok,
          auditWarning: audit.ok ? null : audit.error,
        },
      };
    }

    // Mandatory post-write verification read from Meta — NEVER fake confirmation!
    let confirmRes: { ok: boolean; status: number; json: Record<string, unknown> } | null = null;
    try {
      confirmRes = await graphGetJson(fetchFn, inspectUrl, scoped.accessToken);
    } catch {
      confirmRes = null;
    }

    const readBackStatus = confirmRes?.ok ? String(confirmRes.json.status ?? "").toUpperCase() : "";
    const readBackEffective = confirmRes?.ok
      ? String(confirmRes.json.effective_status ?? "").toUpperCase()
      : "";

    if (!confirmRes?.ok || readBackStatus !== requestedStatus) {
      const audit = await deps.writeAuditLog({
        user_id: deps.userId,
        dashboard_id: dashboardId,
        ad_account_id: scoped.externalAccountId,
        ad_account_record_id: scoped.recordId,
        object_type: objectType,
        object_id: objectId,
        object_name: objectName,
        action: "update_status",
        previous_state: { status: prevStatus, effectiveStatus: prevEffective },
        new_state: {
          requestedStatus,
          observedStatus: readBackStatus || null,
          observedEffectiveStatus: readBackEffective || null,
        },
        result_status: "indeterminate",
        error_code: "confirmation_unavailable",
      });
      return {
        status: 202,
        body: {
          ok: false,
          outcome: "indeterminate",
          confirmedFromMeta: false,
          code: "confirmation_unavailable",
          error:
            "A solicitação foi enviada à Meta, mas não foi possível confirmar o novo status registrado. Consulte novamente antes de repetir a operação.",
          auditLogged: audit.ok,
          auditWarning: audit.ok ? null : audit.error,
        },
      };
    }

    const audit = await deps.writeAuditLog({
      user_id: deps.userId,
      dashboard_id: dashboardId,
      ad_account_id: scoped.externalAccountId,
      ad_account_record_id: scoped.recordId,
      object_type: objectType,
      object_id: objectId,
      object_name: objectName,
      action: "update_status",
      previous_state: { status: prevStatus, effectiveStatus: prevEffective },
      new_state: { status: readBackStatus, effectiveStatus: readBackEffective },
      result_status: "success",
    });

    return {
      status: 200,
      body: {
        ok: true,
        outcome: "confirmed",
        objectId,
        previousStatus: prevStatus,
        previousEffectiveStatus: prevEffective,
        configuredStatus: readBackStatus,
        effectiveStatus: readBackEffective,
        statusInfo: formatEffectiveStatusPtBr(readBackEffective, readBackStatus),
        confirmedFromMeta: true,
        auditLogged: audit.ok,
        auditWarning: audit.ok ? null : audit.error,
      },
    };
  }

  return { status: 400, body: { ok: false, error: "Ação inválida." } };
}
