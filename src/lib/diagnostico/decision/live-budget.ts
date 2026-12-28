import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DecisionBudgetInput } from "./budget-suggestion";
import { isSupportedIsoCurrency } from "./budget-suggestion";

const GRAPH_VERSION = "v21.0";
const NUMERIC_ID_RE = /^\d{5,32}$/;

export type LiveDecisionContext = {
  budget: DecisionBudgetInput | null;
  lastBudgetChangeAt: string | null;
  cooldownHistoryConfirmed: boolean;
  warning: string | null;
};

/**
 * Strictly READ-ONLY loader reusing existing `ad_accounts` scoping and
 * `meta_management_audit_logs` (if migration 017 is applied) to inspect
 * real CBO/ABO budget ownership, official currency, and cooldown history.
 * NEVER executes any write to Meta Graph API.
 */
export async function loadDecisionLiveContextReadOnly(params: {
  supabase: SupabaseClient;
  userId: string;
  dashboardId: string;
  adAccountRecordId?: string | null;
  objectType: "campaign" | "adset";
  objectId: string;
  fetchImpl?: typeof fetch;
}): Promise<LiveDecisionContext> {
  const fetchFn = params.fetchImpl ?? fetch;
  if (!NUMERIC_ID_RE.test(params.objectId)) {
    return {
      budget: null,
      lastBudgetChangeAt: null,
      cooldownHistoryConfirmed: false,
      warning: "ID de objeto Meta inválido para leitura de orçamento.",
    };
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
    return {
      budget: null,
      lastBudgetChangeAt: null,
      cooldownHistoryConfirmed: false,
      warning: "Conta Meta conectada não encontrada para leitura ao vivo de orçamento.",
    };
  }

  const externalAccountId = String(acc.account_id ?? "").trim().replace(/^act_/, "");
  const token = String(acc.access_token);

  // Cooldown lookup (read-only) from meta_management_audit_logs when available
  let lastBudgetChangeAt: string | null = null;
  let cooldownHistoryConfirmed = false;
  try {
    const { data: auditRows, error: auditErr } = await params.supabase
      .from("meta_management_audit_logs")
      .select("created_at,result_status")
      .eq("user_id", params.userId)
      .eq("dashboard_id", params.dashboardId)
      .eq("ad_account_id", externalAccountId)
      .eq("object_id", params.objectId)
      .eq("action", "update_budget")
      .in("result_status", ["success", "indeterminate"])
      .order("created_at", { ascending: false })
      .limit(1);

    if (!auditErr) {
      cooldownHistoryConfirmed = true;
      if (auditRows && auditRows.length > 0 && auditRows[0]?.created_at) {
        lastBudgetChangeAt = String(auditRows[0].created_at);
      }
    }
  } catch {
    cooldownHistoryConfirmed = false;
  }

  if (!NUMERIC_ID_RE.test(externalAccountId)) {
    return {
      budget: null,
      lastBudgetChangeAt,
      cooldownHistoryConfirmed,
      warning: "ID externo numérico da conta Meta inválido.",
    };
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
      return {
        budget: null,
        lastBudgetChangeAt,
        cooldownHistoryConfirmed,
        warning: "Moeda oficial da conta indisponível na Meta.",
      };
    }

    const fields =
      params.objectType === "campaign"
        ? "id,name,account_id,status,effective_status,daily_budget,lifetime_budget"
        : "id,name,account_id,status,effective_status,daily_budget,lifetime_budget,campaign_id";
    const objUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${params.objectId}`);
    objUrl.searchParams.set("fields", fields);
    const objRes = await getJson(objUrl);
    if (!objRes.ok) {
      return {
        budget: null,
        lastBudgetChangeAt,
        cooldownHistoryConfirmed,
        warning: "Não foi possível consultar o orçamento atual na Meta.",
      };
    }

    const returnedAcc = String(objRes.json.account_id ?? "").trim().replace(/^act_/, "");
    if (!returnedAcc || returnedAcc !== externalAccountId) {
      return {
        budget: null,
        lastBudgetChangeAt,
        cooldownHistoryConfirmed,
        warning: "O objeto retornado pela Meta não corresponde à conta selecionada.",
      };
    }

    let parentCampaign: DecisionBudgetInput["parentCampaign"] = null;
    if (
      params.objectType === "adset" &&
      typeof objRes.json.campaign_id === "string" &&
      NUMERIC_ID_RE.test(objRes.json.campaign_id)
    ) {
      const cUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${objRes.json.campaign_id}`);
      cUrl.searchParams.set("fields", "id,name,daily_budget,lifetime_budget");
      const cRes = await getJson(cUrl);
      if (cRes.ok) {
        parentCampaign = {
          id: String(cRes.json.id ?? objRes.json.campaign_id),
          name: String(cRes.json.name ?? ""),
          dailyBudgetMinor: (cRes.json.daily_budget as string | number | undefined) ?? null,
          lifetimeBudgetMinor: (cRes.json.lifetime_budget as string | number | undefined) ?? null,
        };
      } else {
        return {
          budget: null,
          lastBudgetChangeAt,
          cooldownHistoryConfirmed,
          warning: "Falha ao consultar a campanha superior para confirmar CBO/ABO.",
        };
      }
    }

    return {
      budget: {
        objectType: params.objectType,
        objectId: String(objRes.json.id ?? params.objectId),
        objectName: String(objRes.json.name ?? params.objectId),
        accountId: externalAccountId,
        currency: officialCurrency,
        configuredStatus: String(objRes.json.status ?? ""),
        effectiveStatus: String(objRes.json.effective_status ?? ""),
        dailyBudgetMinor: (objRes.json.daily_budget as string | number | undefined) ?? null,
        lifetimeBudgetMinor: (objRes.json.lifetime_budget as string | number | undefined) ?? null,
        parentCampaign,
      },
      lastBudgetChangeAt,
      cooldownHistoryConfirmed,
      warning: null,
    };
  } catch {
    return {
      budget: null,
      lastBudgetChangeAt,
      cooldownHistoryConfirmed,
      warning: "Timeout ou erro de rede ao consultar orçamento na Meta.",
    };
  }
}
