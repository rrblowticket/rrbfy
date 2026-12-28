import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DecisionBudgetInput } from "./budget-suggestion";
import { isSupportedIsoCurrency } from "./budget-suggestion";

const GRAPH_VERSION = "v21.0";
const NUMERIC_ID_RE = /^\d{5,32}$/;

export type LiveDecisionContext = {
  budget: DecisionBudgetInput | null;
  budgetOwnerObjectId: string | null;
  lastBudgetChangeAt: string | null;
  /**
   * Always false when no authoritative external Meta change-history log exists:
   * the internal RRBfy audit table cannot disprove changes made directly in Meta Ads Manager.
   */
  cooldownHistoryConfirmed: boolean;
  externalHistoryNote: string;
  warning: string | null;
};

function cleanAcc(raw: unknown): string {
  return String(raw ?? "").trim().replace(/^act_/, "");
}

/**
 * Strictly READ-ONLY loader reusing existing `ad_accounts` scoping and
 * `meta_management_audit_logs` (if migration 017 is applied) to inspect
 * real CBO/ABO budget ownership, official currency, and internal audit history.
 * NEVER executes any write to Meta Graph API.
 */
export async function loadDecisionLiveContextReadOnly(params: {
  supabase: SupabaseClient;
  userId: string;
  dashboardId: string;
  adAccountRecordId?: string | null;
  objectType: "campaign" | "adset";
  objectId: string;
  expectedParentCampaignId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<LiveDecisionContext> {
  const fetchFn = params.fetchImpl ?? fetch;
  const externalHistoryNote =
    "O log interno da RRBfy não detecta alterações feitas diretamente no Gerenciador de Anúncios da Meta.";

  const fail = (warning: string): LiveDecisionContext => ({
    budget: null,
    budgetOwnerObjectId: null,
    lastBudgetChangeAt: null,
    cooldownHistoryConfirmed: false,
    externalHistoryNote,
    warning,
  });

  if (!NUMERIC_ID_RE.test(params.objectId)) {
    return fail("ID de objeto Meta inválido para leitura de orçamento.");
  }

  let accQuery = params.supabase
    .from("ad_accounts")
    .select("id,account_id,name,access_token,status")
    .eq("user_id", params.userId)
    .eq("dashboard_id", params.dashboardId)
    .eq("platform", "meta");

  if (params.adAccountRecordId) {
    accQuery = accQuery.eq("id", params.adAccountRecordId);
  }

  const { data: acc } = await accQuery.limit(1).maybeSingle();
  if (!acc || acc.status === "inactive" || !acc.access_token) {
    return fail("Conta Meta conectada não encontrada para leitura ao vivo de orçamento.");
  }

  const externalAccountId = cleanAcc(acc.account_id);
  const token = String(acc.access_token);
  if (!NUMERIC_ID_RE.test(externalAccountId)) {
    return fail("ID externo numérico da conta Meta inválido.");
  }

  try {
    const getJson = async (url: URL) => {
      const res = await fetchFn(url.toString(), {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { ok: res.ok, json };
    };

    const accUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/act_${externalAccountId}`);
    accUrl.searchParams.set("fields", "currency");
    const accRes = await getJson(accUrl);
    const officialCurrency = accRes.ok
      ? isSupportedIsoCurrency(typeof accRes.json.currency === "string" ? accRes.json.currency : null)
      : null;

    if (!officialCurrency) {
      return fail("Moeda oficial da conta indisponível na Meta.");
    }

    const fields =
      params.objectType === "campaign"
        ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget"
        : "id,name,account_id,status,effective_status,daily_budget,lifetime_budget,campaign_id";
    const objUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${params.objectId}`);
    objUrl.searchParams.set("fields", fields);
    const objRes = await getJson(objUrl);
    if (!objRes.ok) {
      return fail("Não foi possível consultar o orçamento atual na Meta.");
    }

    const returnedObjId = String(objRes.json.id ?? "").trim();
    if (!returnedObjId || returnedObjId !== params.objectId) {
      return fail("ID do objeto retornado pela Meta diverge do solicitado.");
    }

    const returnedAcc = cleanAcc(objRes.json.account_id);
    if (!returnedAcc || returnedAcc !== externalAccountId) {
      return fail("O objeto retornado pela Meta não corresponde à conta selecionada.");
    }

    let parentCampaign: DecisionBudgetInput["parentCampaign"] = null;
    let budgetOwnerObjectId = params.objectId;

    if (params.objectType === "adset") {
      const parentId = typeof objRes.json.campaign_id === "string" ? objRes.json.campaign_id.trim() : "";
      if (!NUMERIC_ID_RE.test(parentId)) {
        return fail("Campanha superior ausente ou inválida para confirmar CBO/ABO.");
      }
      if (
        params.expectedParentCampaignId &&
        parentId !== params.expectedParentCampaignId.trim()
      ) {
        return fail("O conjunto selecionado não pertence à campanha filtrada.");
      }

      const cUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${parentId}`);
      cUrl.searchParams.set("fields", "id,name,account_id,daily_budget,lifetime_budget");
      const cRes = await getJson(cUrl);
      if (!cRes.ok) {
        return fail("Falha ao consultar a campanha superior para confirmar CBO/ABO.");
      }

      const returnedParentId = String(cRes.json.id ?? "").trim();
      const returnedParentAcc = cleanAcc(cRes.json.account_id);
      if (!returnedParentId || returnedParentId !== parentId) {
        return fail("ID da campanha superior retornado pela Meta diverge do esperado.");
      }
      if (!returnedParentAcc || returnedParentAcc !== externalAccountId) {
        return fail("A campanha superior não pertence à mesma conta selecionada.");
      }

      parentCampaign = {
        id: returnedParentId,
        name: String(cRes.json.name ?? ""),
        dailyBudgetMinor: (cRes.json.daily_budget as string | number | undefined) ?? null,
        lifetimeBudgetMinor: (cRes.json.lifetime_budget as string | number | undefined) ?? null,
      };

      const parentHasBudget =
        Number(parentCampaign.dailyBudgetMinor ?? 0) > 0 ||
        Number(parentCampaign.lifetimeBudgetMinor ?? 0) > 0;
      if (parentHasBudget) {
        budgetOwnerObjectId = returnedParentId; // CBO: check audit log for campaign!
      }
    }

    // Look up internal RRBfy audit log for the ACTUAL budget owner object (campaign for CBO, adset for ABO).
    // IMPORTANT: Absence of rows NEVER proves no change occurred in Meta Ads Manager!
    let lastBudgetChangeAt: string | null = null;
    try {
      const { data: auditRows, error: auditErr } = await params.supabase
        .from("meta_management_audit_logs")
        .select("created_at,result_status")
        .eq("user_id", params.userId)
        .eq("dashboard_id", params.dashboardId)
        .eq("ad_account_id", externalAccountId)
        .eq("object_id", budgetOwnerObjectId)
        .eq("action", "update_budget")
        .in("result_status", ["success", "indeterminate"])
        .order("created_at", { ascending: false })
        .limit(1);

      if (!auditErr && auditRows && auditRows.length > 0 && auditRows[0]?.created_at) {
        lastBudgetChangeAt = String(auditRows[0].created_at);
      }
    } catch {
      lastBudgetChangeAt = null;
    }

    return {
      budget: {
        objectType: params.objectType,
        objectId: returnedObjId,
        objectName: String(objRes.json.name ?? returnedObjId),
        accountId: externalAccountId,
        currency: officialCurrency,
        configuredStatus: String(objRes.json.status ?? ""),
        effectiveStatus: String(objRes.json.effective_status ?? ""),
        dailyBudgetMinor: (objRes.json.daily_budget as string | number | undefined) ?? null,
        lifetimeBudgetMinor: (objRes.json.lifetime_budget as string | number | undefined) ?? null,
        parentCampaign,
      },
      budgetOwnerObjectId,
      lastBudgetChangeAt,
      // Internal RRBfy logs cannot detect external edits made directly in Meta Ads Manager.
      // Returning lastBudgetChangeAt still lets recent internal edits trigger active cooldown.
      cooldownHistoryConfirmed: false,
      externalHistoryNote,
      warning: null,
    };
  } catch {
    return fail("Timeout ou erro de rede ao consultar orçamento na Meta.");
  }
}
