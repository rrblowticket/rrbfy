async function credentialCacheKey(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
export type OperationalStatusClassification = {
  effectiveStatus: string;
  isActive: boolean;
  isPaused: boolean;
  isArchived: boolean;
  labelPtBr: string;
};

export type DiscoveredMetaBusiness = {
  id: string;
  name: string;
  isPersonal: boolean;
};

export type DiscoveredMetaAdAccount = {
  accountId: string;
  name: string;
  accountStatus: number;
  status: "active" | "paused";
  currency: string | null;
  amountSpent: number | null;
  spendCap: number | null;
  fundingSourceDisplay: string | null;
  businessId: string | null;
  businessName: string | null;
};

export type LiveMetaAccountDetails = {
  id: string;
  name: string | null;
  account_status: number | null;
  account_status_label: string;
  is_restricted: boolean;
  currency: string | null;
  amount_spent: number | null;
  spend_cap: number | null;
  funding_source_display: string | null;
};

export type LiveMetaCampaignDetail = {
  id: string;
  name: string;
  effective_status: string;
  budget: number;
  budget_type: "CBO" | "ABO" | null;
  max_spend: number | null;
  updated_time: string | null;
};

export type LiveMetaAdsetDetail = {
  id: string;
  name: string;
  campaign_id: string | null;
  effective_status: string;
  budget: number;
  bid_cap: number | null;
  min_spend: number | null;
  max_spend: number | null;
  updated_time: string | null;
};

export type LiveMetaAdEnrichment = {
  effective_status: string;
  paused_at: string | null;
  budget: number;
  budget_type: "CBO" | "ABO" | null;
  creative_format: "video" | "image" | "carousel" | null;
  thumbnail_url: string | null;
  adset_id: string | null;
  campaign_id: string | null;
  name?: string | null;
  updated_time?: string | null;
  adset_name?: string | null;
  campaign_name?: string | null;
  bid_cap?: number | null;
  min_spend?: number | null;
  max_spend?: number | null;
};

export type LiveMetaAccountAdsCatalog = {
  fetchedOk: boolean;
  complete: boolean;
  ads: Map<string, LiveMetaAdEnrichment>;
  adsets: Map<string, string>;
  campaigns: Map<string, string>;
  accountDetails?: LiveMetaAccountDetails | null;
  campaignDetails?: Map<string, LiveMetaCampaignDetail>;
  adsetDetails?: Map<string, LiveMetaAdsetDetail>;
  errorMessage?: string | null;
};

type MetaAdGraphNode = {
  id?: string;
  name?: string;
  effective_status?: string;
  status?: string;
  updated_time?: string;
  adset?: {
    id?: string;
    name?: string;
    effective_status?: string;
    status?: string;
    daily_budget?: string;
    lifetime_budget?: string;
    bid_amount?: string;
    daily_min_spend_target?: string;
    daily_spend_cap?: string;
    updated_time?: string;
  };
  campaign?: {
    id?: string;
    name?: string;
    effective_status?: string;
    status?: string;
    daily_budget?: string;
    lifetime_budget?: string;
    spend_cap?: string;
    updated_time?: string;
  };
  creative?: {
    id?: string;
    thumbnail_url?: string;
    image_url?: string;
    video_id?: string;
    object_story_spec?: {
      video_data?: {
        video_id?: string;
        image_url?: string;
      };
      link_data?: {
        picture?: string;
        child_attachments?: unknown[];
      };
      photo_data?: {
        url?: string;
      };
    };
  };
};

type MetaAdAccountGraphNode = {
  id?: string;
  account_id?: string;
  name?: string;
  account_status?: number;
  currency?: string;
  amount_spent?: string;
  spend_cap?: string;
  funding_source_details?: {
    display_string?: string;
  };
  business?: {
    id?: string;
    name?: string;
  };
};

const GRAPH_VERSION = "v21.0";
const CATALOG_TTL_MS = 45_000;
const CATALOG_CACHE = new Map<
  string,
  { expiresAt: number; catalog: LiveMetaAccountAdsCatalog }
>();

function normStatus(raw: string | null | undefined): string {
  return (raw ?? "").trim().toUpperCase();
}

export function isSyntheticCsvAdId(adId: string | null | undefined): boolean {
  return Boolean(adId && adId.trim().toLowerCase().startsWith("csv_"));
}

export function resolveEffectiveMetaAdStatus(input: {
  adEffectiveStatus?: string | null;
  adStatus?: string | null;
  adsetEffectiveStatus?: string | null;
  adsetStatus?: string | null;
  campaignEffectiveStatus?: string | null;
  campaignStatus?: string | null;
}): string {
  const adOwn = normStatus(input.adStatus);
  const adEff = normStatus(input.adEffectiveStatus) || adOwn;
  const adsetEff =
    normStatus(input.adsetEffectiveStatus) || normStatus(input.adsetStatus);
  const campEff =
    normStatus(input.campaignEffectiveStatus) || normStatus(input.campaignStatus);

  const all = [adEff, adOwn, adsetEff, campEff];
  if (all.includes("DELETED")) return "DELETED";
  if (
    all.includes("ARCHIVED") ||
    all.includes("CAMPAIGN_ARCHIVED") ||
    all.includes("ADSET_ARCHIVED")
  ) {
    return "ARCHIVED";
  }
  if (
    campEff === "PAUSED" ||
    campEff === "CAMPAIGN_PAUSED" ||
    adEff === "CAMPAIGN_PAUSED"
  ) {
    return "CAMPAIGN_PAUSED";
  }
  if (
    adsetEff === "PAUSED" ||
    adsetEff === "ADSET_PAUSED" ||
    adEff === "ADSET_PAUSED"
  ) {
    return "ADSET_PAUSED";
  }
  if (adOwn === "PAUSED" || adEff === "PAUSED") {
    return "PAUSED";
  }
  return adEff || "PAUSED";
}

export function classifyOperationalStatus(
  rawEffectiveStatus?: string | null,
  rawStatus?: string | null,
): OperationalStatusClassification {
  const eff = normStatus(rawEffectiveStatus) || normStatus(rawStatus) || "ACTIVE";
  const isActive = eff === "ACTIVE";
  const isArchived =
    eff === "ARCHIVED" ||
    eff === "DELETED" ||
    eff.includes("ARCHIV") ||
    eff.includes("DELET");
  const isPaused = !isActive && !isArchived;

  let labelPtBr = "Desativado";
  if (eff === "ACTIVE") {
    labelPtBr = "Ativo";
  } else if (eff === "DELETED") {
    labelPtBr = "Excluído";
  } else if (
    eff === "ARCHIVED" ||
    eff === "CAMPAIGN_ARCHIVED" ||
    eff === "ADSET_ARCHIVED"
  ) {
    labelPtBr = "Arquivado";
  } else if (eff === "CAMPAIGN_PAUSED") {
    labelPtBr = "Campanha desativada";
  } else if (eff === "ADSET_PAUSED") {
    labelPtBr = "Conjunto desativado";
  } else if (eff === "DISAPPROVED") {
    labelPtBr = "Rejeitado";
  } else if (eff === "WITH_ISSUES") {
    labelPtBr = "Com erro";
  } else if (
    eff === "PENDING_REVIEW" ||
    eff === "IN_PROCESS" ||
    eff === "PREAPPROVED"
  ) {
    labelPtBr = "Em análise";
  } else if (eff === "PENDING_BILLING_INFO") {
    labelPtBr = "Sem cobrança";
  }

  return {
    effectiveStatus: eff,
    isActive,
    isPaused,
    isArchived,
    labelPtBr,
  };
}

export function parseImportedMetaStatus(rawStatus?: string | null): string {
  const normalized = (rawStatus ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (!normalized) return "ACTIVE";
  if (normalized.includes("arquiv") || normalized.includes("archiv")) {
    return "ARCHIVED";
  }
  if (normalized.includes("exclu") || normalized.includes("delet")) {
    return "DELETED";
  }
  if (
    normalized.includes("campanha desativ") ||
    normalized.includes("campaign_paused") ||
    normalized.includes("campaign paused")
  ) {
    return "CAMPAIGN_PAUSED";
  }
  if (
    (normalized.includes("conjunto") &&
      (normalized.includes("desativ") || normalized.includes("paus"))) ||
    normalized.includes("adset_paused") ||
    normalized.includes("adset paused")
  ) {
    return "ADSET_PAUSED";
  }
  if (
    normalized.includes("paus") ||
    normalized.includes("desativ") ||
    normalized.includes("inativ") ||
    normalized.includes("nao esta veiculando") ||
    normalized.includes("not delivering") ||
    normalized.includes("rejeit") ||
    normalized.includes("disapprov") ||
    normalized.includes("erro") ||
    normalized.includes("issue") ||
    normalized.includes("analise") ||
    normalized.includes("review") ||
    normalized === "off"
  ) {
    return "PAUSED";
  }
  if (
    normalized === "active" ||
    normalized === "ativo" ||
    normalized === "veiculando" ||
    normalized === "delivering" ||
    normalized.startsWith("ativo") ||
    normalized.startsWith("active")
  ) {
    return "ACTIVE";
  }
  return "PAUSED";
}

function centsToUnits(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n) / 100;
}

export function mapMetaAccountStatusLabel(code?: number | null): {
  label: string;
  isRestricted: boolean;
  isActive: boolean;
} {
  switch (code) {
    case 1:
      return { label: "Ativa", isRestricted: false, isActive: true };
    case 2:
      return { label: "Desativada", isRestricted: true, isActive: false };
    case 3:
      return { label: "Pendente", isRestricted: true, isActive: false };
    case 7:
      return { label: "Em análise", isRestricted: true, isActive: false };
    case 8:
      return { label: "Aguardando pagamento", isRestricted: true, isActive: false };
    case 9:
      return { label: "Em carência", isRestricted: true, isActive: false };
    case 100:
    case 101:
      return { label: "Encerrada", isRestricted: true, isActive: false };
    default:
      return { label: "Pausada", isRestricted: false, isActive: false };
  }
}

export function isRestrictedOperationalStatus(
  rawEffectiveStatus?: string | null,
): boolean {
  const s = normStatus(rawEffectiveStatus);
  return (
    s === "DISAPPROVED" ||
    s === "WITH_ISSUES" ||
    s === "PENDING_BILLING_INFO" ||
    s === "CAMPAIGN_DISAPPROVED" ||
    s === "ADSET_DISAPPROVED" ||
    s === "ACCOUNT_DISABLED" ||
    s === "IN_GRACE_PERIOD" ||
    s === "UNSETTLED"
  );
}

type DiscoveryResult = {
  ok: boolean;
  profileName: string | null;
  profileId: string | null;
  businesses: DiscoveredMetaBusiness[];
  accounts: DiscoveredMetaAdAccount[];
  error: string | null;
};

const DISCOVERY_TTL_MS = 5 * 60_000;
const DISCOVERY_CACHE = new Map<
  string,
  { expiresAt: number; result: DiscoveryResult }
>();

function normalizeDiscoveredAccount(
  raw: MetaAdAccountGraphNode,
  fallbackBusiness?: { id: string | null; name: string | null },
): DiscoveredMetaAdAccount | null {
  const accountId = String(raw.account_id || raw.id || "")
    .trim()
    .replace(/^act_/, "");
  if (!accountId) return null;
  const statusCode = Number(raw.account_status ?? 0);
  const businessId = raw.business?.id?.trim() || fallbackBusiness?.id?.trim() || null;
  const businessName =
    raw.business?.name?.trim() || fallbackBusiness?.name?.trim() || null;
  return {
    accountId,
    name: (raw.name ?? "").trim() || `Conta ${accountId}`,
    accountStatus: Number.isFinite(statusCode) ? statusCode : 0,
    status: statusCode === 1 ? "active" : "paused",
    currency: raw.currency ?? null,
    amountSpent: centsToUnits(raw.amount_spent),
    spendCap: centsToUnits(raw.spend_cap),
    fundingSourceDisplay: raw.funding_source_details?.display_string ?? null,
    businessId,
    businessName,
  };
}

function mergeDiscoveredAccount(
  map: Map<string, DiscoveredMetaAdAccount>,
  incoming: DiscoveredMetaAdAccount,
) {
  const existing = map.get(incoming.accountId);
  if (!existing) {
    map.set(incoming.accountId, incoming);
    return;
  }
  map.set(incoming.accountId, {
    ...existing,
    businessId: existing.businessId || incoming.businessId,
    businessName: existing.businessName || incoming.businessName,
    amountSpent: existing.amountSpent ?? incoming.amountSpent,
    spendCap: existing.spendCap ?? incoming.spendCap,
    fundingSourceDisplay:
      existing.fundingSourceDisplay ?? incoming.fundingSourceDisplay,
    currency: existing.currency ?? incoming.currency,
  });
}

async function fetchRawJsonWithTimeout<T>(
  urlStr: string,
  timeoutMs: number,
): Promise<{ ok: boolean; json?: T; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      cache: "no-store",
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as
      | (T & { error?: { message?: string } })
      | null;
    if (!res.ok || !json || json.error) {
      return {
        ok: false,
        error: json?.error?.message ?? `HTTP ${res.status}`,
      };
    }
    return { ok: true, json };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Falha de rede na Meta API",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverMetaAdAccounts(
  accessToken: string,
  opts?: { timeoutMs?: number; forceRefresh?: boolean },
): Promise<DiscoveryResult> {
  const token = accessToken.trim();
  if (!token) {
    return {
      ok: false,
      profileName: null,
      profileId: null,
      businesses: [],
      accounts: [],
      error: "Token de acesso Meta ausente.",
    };
  }

  const cacheKey = await credentialCacheKey(token);
  if (!opts?.forceRefresh) {
    const cached = DISCOVERY_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const timeoutMs = opts?.timeoutMs ?? 8000;
  const accountFields =
    "id,account_id,name,account_status,currency,amount_spent,spend_cap,funding_source_details,business{id,name}";

  const meUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me`);
  meUrl.searchParams.set("fields", "id,name");
  meUrl.searchParams.set("access_token", token);

  const accUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/adaccounts`);
  accUrl.searchParams.set("fields", accountFields);
  accUrl.searchParams.set("limit", "100");
  accUrl.searchParams.set("access_token", token);

  const mePromise = fetchRawJsonWithTimeout<{ id?: string; name?: string }>(
    meUrl.toString(),
    timeoutMs,
  );

  const accountsMap = new Map<string, DiscoveredMetaAdAccount>();
  const businessesMap = new Map<string, DiscoveredMetaBusiness>();
  let firstError: string | null = null;
  let fetchedAnyOk = false;

  let nextAccUrl: string | null = accUrl.toString();
  let pageCount = 0;
  while (nextAccUrl && pageCount < 10) {
    pageCount += 1;
    const page: {
      ok: boolean;
      json?: {
        data?: MetaAdAccountGraphNode[];
        paging?: { next?: string };
      };
      error?: string;
    } = await fetchRawJsonWithTimeout<{
      data?: MetaAdAccountGraphNode[];
      paging?: { next?: string };
    }>(nextAccUrl, timeoutMs);
    if (!page.ok || !page.json) {
      if (!fetchedAnyOk) firstError = page.error ?? "Erro ao consultar contas na Meta.";
      break;
    }
    fetchedAnyOk = true;
    for (const rawAcc of page.json.data ?? []) {
      const normalized = normalizeDiscoveredAccount(rawAcc);
      if (!normalized) continue;
      mergeDiscoveredAccount(accountsMap, normalized);
      if (normalized.businessId) {
        businessesMap.set(normalized.businessId, {
          id: normalized.businessId,
          name: normalized.businessName || `BM ${normalized.businessId}`,
          isPersonal: false,
        });
      }
    }
    nextAccUrl = page.json.paging?.next ?? null;
  }

  // Paginated Business Portfolio discovery so newly created accounts (e.g. IAB2) always appear
  // AND existing accounts discovered via /me/adaccounts get their BM id/name merged in.
  try {
    const bizFields =
      "id,name,owned_ad_accounts.limit(100){id,account_id,name,account_status,currency,amount_spent,spend_cap,funding_source_details},client_ad_accounts.limit(100){id,account_id,name,account_status,currency,amount_spent,spend_cap,funding_source_details}";
    const bizUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/businesses`);
    bizUrl.searchParams.set("fields", bizFields);
    bizUrl.searchParams.set("limit", "100");
    bizUrl.searchParams.set("access_token", token);

    let nextBizUrl: string | null = bizUrl.toString();
    let bizPages = 0;
    while (nextBizUrl && bizPages < 5) {
      bizPages += 1;
      type BizPagePayload = {
        data?: Array<{
          id?: string;
          name?: string;
          owned_ad_accounts?: { data?: MetaAdAccountGraphNode[] };
          client_ad_accounts?: { data?: MetaAdAccountGraphNode[] };
        }>;
        paging?: { next?: string };
      };
      const bizRes: { ok: boolean; json?: BizPagePayload; error?: string } =
        await fetchRawJsonWithTimeout<BizPagePayload>(nextBizUrl, timeoutMs);

      if (!bizRes.ok || !bizRes.json?.data) {
        break;
      }

      fetchedAnyOk = true;
      for (const biz of bizRes.json.data) {
        const bizId = biz.id?.trim() || null;
        const bizName = biz.name?.trim() || (bizId ? `BM ${bizId}` : null);
        if (bizId && bizName) {
          businessesMap.set(bizId, {
            id: bizId,
            name: bizName,
            isPersonal: false,
          });
        }
        const nodes = [
          ...(biz.owned_ad_accounts?.data ?? []),
          ...(biz.client_ad_accounts?.data ?? []),
        ];
        for (const rawAcc of nodes) {
          const normalized = normalizeDiscoveredAccount(rawAcc, {
            id: bizId,
            name: bizName,
          });
          if (normalized) {
            mergeDiscoveredAccount(accountsMap, normalized);
          }
        }
      }

      nextBizUrl = bizRes.json.paging?.next ?? null;
    }
  } catch {
    /* Optional business_management discovery; /me/adaccounts remains primary */
  }

  const meRes = await mePromise;
  const profileName = meRes.ok ? (meRes.json?.name ?? null) : null;
  const personalLabel = profileName
    ? `${profileName} (Sua conta)`
    : "Sua conta (Pessoal)";

  let hasPersonal = false;
  const accounts = Array.from(accountsMap.values())
    .map((acc) => {
      if (!acc.businessId) {
        hasPersonal = true;
        return {
          ...acc,
          businessId: "personal",
          businessName: personalLabel,
        };
      }
      return acc;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));

  if (hasPersonal) {
    businessesMap.set("personal", {
      id: "personal",
      name: personalLabel,
      isPersonal: true,
    });
  }

  const businesses = Array.from(businessesMap.values()).sort((a, b) => {
    if (a.isPersonal !== b.isPersonal) {
      return a.isPersonal ? 1 : -1;
    }
    return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  });

  const result: DiscoveryResult = {
    ok: fetchedAnyOk,
    profileName,
    profileId: meRes.ok ? (meRes.json?.id ?? null) : null,
    businesses,
    accounts,
    error: fetchedAnyOk ? null : (firstError ?? meRes.error ?? "Erro ao consultar Meta API."),
  };

  if (result.ok) {
    DISCOVERY_CACHE.set(cacheKey, {
      expiresAt: Date.now() + DISCOVERY_TTL_MS,
      result,
    });
  }

  return result;
}

function emptyCatalog(errorMessage?: string | null): LiveMetaAccountAdsCatalog {
  return {
    fetchedOk: false,
    complete: false,
    ads: new Map(),
    adsets: new Map(),
    campaigns: new Map(),
    accountDetails: null,
    campaignDetails: new Map(),
    adsetDetails: new Map(),
    errorMessage: errorMessage ?? null,
  };
}

function extractAdEnrichment(
  ad: MetaAdGraphNode,
  overrideStatus?: string,
): LiveMetaAdEnrichment {
  const resolved =
    overrideStatus ??
    resolveEffectiveMetaAdStatus({
      adEffectiveStatus: ad.effective_status,
      adStatus: ad.status,
      adsetEffectiveStatus: ad.adset?.effective_status,
      adsetStatus: ad.adset?.status,
      campaignEffectiveStatus: ad.campaign?.effective_status,
      campaignStatus: ad.campaign?.status,
    });

  const campBudget = centsToUnits(
    ad.campaign?.daily_budget ?? ad.campaign?.lifetime_budget,
  );
  const adsetBudget = centsToUnits(
    ad.adset?.daily_budget ?? ad.adset?.lifetime_budget,
  );
  let budgetType: "CBO" | "ABO" | null = null;
  let budget = 0;
  if (campBudget !== null) {
    budgetType = "CBO";
    budget = campBudget;
  } else if (adsetBudget !== null) {
    budgetType = "ABO";
    budget = adsetBudget;
  }

  const spec = ad.creative?.object_story_spec;
  let creativeFormat: "video" | "image" | "carousel" | null = null;
  if (ad.creative?.video_id || spec?.video_data) {
    creativeFormat = "video";
  } else if (
    spec?.link_data?.child_attachments &&
    spec.link_data.child_attachments.length > 0
  ) {
    creativeFormat = "carousel";
  } else if (
    ad.creative?.thumbnail_url ||
    ad.creative?.image_url ||
    spec?.link_data ||
    spec?.photo_data
  ) {
    creativeFormat = "image";
  }

  const thumbnailUrl =
    ad.creative?.thumbnail_url ??
    ad.creative?.image_url ??
    spec?.video_data?.image_url ??
    spec?.link_data?.picture ??
    spec?.photo_data?.url ??
    null;

  return {
    effective_status: resolved,
    paused_at: resolved !== "ACTIVE" ? (ad.updated_time ?? null) : null,
    budget,
    budget_type: budgetType,
    creative_format: creativeFormat,
    thumbnail_url: thumbnailUrl,
    adset_id: ad.adset?.id ?? null,
    campaign_id: ad.campaign?.id ?? null,
    name: ad.name ?? null,
    updated_time: ad.updated_time ?? null,
    adset_name: ad.adset?.name ?? null,
    campaign_name: ad.campaign?.name ?? null,
    bid_cap: centsToUnits(ad.adset?.bid_amount),
    min_spend: centsToUnits(ad.adset?.daily_min_spend_target),
    max_spend:
      centsToUnits(ad.adset?.daily_spend_cap) ??
      centsToUnits(ad.campaign?.spend_cap),
  };
}

async function fetchJsonWithTimeout(
  urlStr: string,
  timeoutMs: number,
): Promise<{
  ok: boolean;
  data?: MetaAdGraphNode[];
  paging?: { next?: string };
  error?: { message?: string };
} | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      cache: "no-store",
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as {
      data?: MetaAdGraphNode[];
      paging?: { next?: string };
      error?: { message?: string };
    };
    if (!res.ok || json.error || !Array.isArray(json.data)) {
      return { ok: false, error: json.error ?? { message: `HTTP ${res.status}` } };
    }
    return { ok: true, data: json.data, paging: json.paging };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLiveMetaAccountAdsCatalog(
  externalAccountId: string,
  accessToken: string,
  opts?: { forceRefresh?: boolean; timeoutMs?: number },
): Promise<LiveMetaAccountAdsCatalog> {
  const cleanId = externalAccountId.trim().replace(/^act_/, "");
  const token = accessToken.trim();
  if (!cleanId || cleanId === "csv_import" || !token) {
    return emptyCatalog();
  }

  const cacheKey = `${cleanId}:${await credentialCacheKey(token)}`;
  if (!opts?.forceRefresh) {
    const cached = CATALOG_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.catalog;
    }
  }

  const timeoutMs = opts?.timeoutMs ?? 6000;
  const fields =
    "id,name,effective_status,status,updated_time,adset{id,name,effective_status,status,daily_budget,lifetime_budget,bid_amount,daily_min_spend_target,daily_spend_cap,updated_time},campaign{id,name,effective_status,status,daily_budget,lifetime_budget,spend_cap,updated_time},creative{id,thumbnail_url,image_url,video_id,object_story_spec}";

  const ads = new Map<string, LiveMetaAdEnrichment>();
  const adsets = new Map<string, string>();
  const campaigns = new Map<string, string>();
  const campaignDetails = new Map<string, LiveMetaCampaignDetail>();
  const adsetDetails = new Map<string, LiveMetaAdsetDetail>();
  let accountDetails: LiveMetaAccountDetails | null = null;
  let errorMessage: string | null = null;

  // Lightweight parallel GET fetches for account metadata, campaigns & adsets (including 0-spend entities!)
  const accountUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanId}`);
  accountUrl.searchParams.set(
    "fields",
    "id,name,account_status,currency,amount_spent,spend_cap,funding_source_details",
  );
  accountUrl.searchParams.set("access_token", token);

  const campaignsUrl = new URL(
    `https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanId}/campaigns`,
  );
  campaignsUrl.searchParams.set(
    "fields",
    "id,name,effective_status,status,daily_budget,lifetime_budget,spend_cap,updated_time",
  );
  campaignsUrl.searchParams.set("limit", "500");
  campaignsUrl.searchParams.set("access_token", token);

  const adsetsUrl = new URL(
    `https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanId}/adsets`,
  );
  adsetsUrl.searchParams.set(
    "fields",
    "id,name,campaign_id,effective_status,status,daily_budget,lifetime_budget,bid_amount,daily_min_spend_target,daily_spend_cap,updated_time",
  );
  adsetsUrl.searchParams.set("limit", "500");
  adsetsUrl.searchParams.set("access_token", token);

  const accountPromise = fetchRawJsonWithTimeout<MetaAdAccountGraphNode>(
    accountUrl.toString(),
    timeoutMs,
  );
  const campaignsPromise = fetchRawJsonWithTimeout<{
    data?: Array<{
      id?: string;
      name?: string;
      effective_status?: string;
      status?: string;
      daily_budget?: string;
      lifetime_budget?: string;
      spend_cap?: string;
      updated_time?: string;
    }>;
  }>(campaignsUrl.toString(), timeoutMs);
  const adsetsPromise = fetchRawJsonWithTimeout<{
    data?: Array<{
      id?: string;
      name?: string;
      campaign_id?: string;
      effective_status?: string;
      status?: string;
      daily_budget?: string;
      lifetime_budget?: string;
      bid_amount?: string;
      daily_min_spend_target?: string;
      daily_spend_cap?: string;
      updated_time?: string;
    }>;
  }>(adsetsUrl.toString(), timeoutMs);

  const primaryUrl = new URL(
    `https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanId}/ads`,
  );
  primaryUrl.searchParams.set("fields", fields);
  primaryUrl.searchParams.set("limit", "500");
  primaryUrl.searchParams.set("access_token", token);

  let nextUrl: string | null = primaryUrl.toString();
  let pages = 0;
  let fetchedAnyPageOk = false;
  let abortedMidPagination = false;
  const MAX_PAGES = 10;

  while (nextUrl && pages < MAX_PAGES) {
    pages += 1;
    const page = await fetchJsonWithTimeout(nextUrl, timeoutMs);
    if (!page || !page.ok || !page.data) {
      if (fetchedAnyPageOk) {
        abortedMidPagination = true;
      } else if (page?.error?.message) {
        errorMessage = page.error.message;
      }
      break;
    }
    fetchedAnyPageOk = true;

    for (const ad of page.data) {
      if (!ad.id) continue;
      const enrichment = extractAdEnrichment(ad);
      ads.set(ad.id, enrichment);

      if (ad.campaign?.id) {
        const campStatus =
          normStatus(ad.campaign.effective_status) ||
          normStatus(ad.campaign.status) ||
          "ACTIVE";
        campaigns.set(ad.campaign.id, campStatus);
        if (!campaignDetails.has(ad.campaign.id)) {
          const campBudget = centsToUnits(
            ad.campaign.daily_budget ?? ad.campaign.lifetime_budget,
          );
          campaignDetails.set(ad.campaign.id, {
            id: ad.campaign.id,
            name: ad.campaign.name ?? ad.campaign.id,
            effective_status: campStatus,
            budget: campBudget ?? 0,
            budget_type: campBudget !== null ? "CBO" : null,
            max_spend: centsToUnits(ad.campaign.spend_cap),
            updated_time: ad.campaign.updated_time ?? null,
          });
        }
      }
      if (ad.adset?.id) {
        const campStatus =
          normStatus(ad.campaign?.effective_status) ||
          normStatus(ad.campaign?.status);
        const adsetStatus = resolveEffectiveMetaAdStatus({
          adEffectiveStatus: ad.adset.effective_status,
          adStatus: ad.adset.status,
          campaignEffectiveStatus: campStatus,
        });
        adsets.set(ad.adset.id, adsetStatus);
        if (!adsetDetails.has(ad.adset.id)) {
          const asBudget = centsToUnits(
            ad.adset.daily_budget ?? ad.adset.lifetime_budget,
          );
          adsetDetails.set(ad.adset.id, {
            id: ad.adset.id,
            name: ad.adset.name ?? ad.adset.id,
            campaign_id: ad.campaign?.id ?? null,
            effective_status: adsetStatus,
            budget: asBudget ?? 0,
            bid_cap: centsToUnits(ad.adset.bid_amount),
            min_spend: centsToUnits(ad.adset.daily_min_spend_target),
            max_spend: centsToUnits(ad.adset.daily_spend_cap),
            updated_time: ad.adset.updated_time ?? null,
          });
        }
      }
    }

    nextUrl = page.paging?.next ?? null;
  }

  const [accRes, campsRes, adsetsRes] = await Promise.all([
    accountPromise,
    campaignsPromise,
    adsetsPromise,
  ]);

  if (accRes.ok && accRes.json) {
    const code = Number(accRes.json.account_status ?? 0);
    const statusInfo = mapMetaAccountStatusLabel(
      Number.isFinite(code) ? code : null,
    );
    accountDetails = {
      id: cleanId,
      name: accRes.json.name ?? null,
      account_status: Number.isFinite(code) ? code : null,
      account_status_label: statusInfo.label,
      is_restricted: statusInfo.isRestricted,
      currency: accRes.json.currency ?? null,
      amount_spent: centsToUnits(accRes.json.amount_spent),
      spend_cap: centsToUnits(accRes.json.spend_cap),
      funding_source_display:
        accRes.json.funding_source_details?.display_string ?? null,
    };
  }

  if (campsRes.ok && Array.isArray(campsRes.json?.data)) {
    for (const c of campsRes.json.data) {
      if (!c.id) continue;
      const campStatus =
        normStatus(c.effective_status) || normStatus(c.status) || "PAUSED";
      const campBudget = centsToUnits(c.daily_budget ?? c.lifetime_budget);
      campaigns.set(c.id, campStatus);
      campaignDetails.set(c.id, {
        id: c.id,
        name: c.name ?? c.id,
        effective_status: campStatus,
        budget: campBudget ?? 0,
        budget_type: campBudget !== null ? "CBO" : null,
        max_spend: centsToUnits(c.spend_cap),
        updated_time: c.updated_time ?? null,
      });
    }
  }

  if (adsetsRes.ok && Array.isArray(adsetsRes.json?.data)) {
    for (const a of adsetsRes.json.data) {
      if (!a.id) continue;
      const parentCampStatus = a.campaign_id
        ? campaigns.get(a.campaign_id)
        : undefined;
      const adsetStatus = resolveEffectiveMetaAdStatus({
        adEffectiveStatus: a.effective_status,
        adStatus: a.status,
        campaignEffectiveStatus: parentCampStatus,
      });
      const asBudget = centsToUnits(a.daily_budget ?? a.lifetime_budget);
      adsets.set(a.id, adsetStatus);
      adsetDetails.set(a.id, {
        id: a.id,
        name: a.name ?? a.id,
        campaign_id: a.campaign_id ?? null,
        effective_status: adsetStatus,
        budget: asBudget ?? 0,
        bid_cap: centsToUnits(a.bid_amount),
        min_spend: centsToUnits(a.daily_min_spend_target),
        max_spend: centsToUnits(a.daily_spend_cap),
        updated_time: a.updated_time ?? null,
      });
    }
  }

  const complete = fetchedAnyPageOk && !abortedMidPagination && nextUrl === null;

  if (fetchedAnyPageOk) {
    try {
      const archUrl = new URL(
        `https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanId}/ads`,
      );
      archUrl.searchParams.set("fields", fields);
      archUrl.searchParams.set("effective_status", JSON.stringify(["ARCHIVED"]));
      archUrl.searchParams.set("limit", "500");
      archUrl.searchParams.set("access_token", token);

      let archNext: string | null = archUrl.toString();
      let archPages = 0;
      while (archNext && archPages < 4) {
        archPages += 1;
        const page = await fetchJsonWithTimeout(archNext, timeoutMs);
        if (!page || !page.ok || !page.data) break;
        for (const ad of page.data) {
          if (!ad.id || ads.has(ad.id)) continue;
          const resolved = resolveEffectiveMetaAdStatus({
            adEffectiveStatus: ad.effective_status,
            adStatus: ad.status,
            adsetEffectiveStatus: ad.adset?.effective_status,
            adsetStatus: ad.adset?.status,
            campaignEffectiveStatus: ad.campaign?.effective_status,
            campaignStatus: ad.campaign?.status,
          });
          const archStatus =
            resolved === "DELETED" || resolved === "ARCHIVED"
              ? resolved
              : "ARCHIVED";
          ads.set(ad.id, extractAdEnrichment(ad, archStatus));
        }
        archNext = page.paging?.next ?? null;
      }
    } catch {
      /* Supplementary archived fetch must not break primary catalog */
    }
  }

  const catalog: LiveMetaAccountAdsCatalog = {
    fetchedOk: fetchedAnyPageOk,
    complete,
    ads,
    adsets,
    campaigns,
    accountDetails,
    campaignDetails,
    adsetDetails,
    errorMessage,
  };

  if (catalog.fetchedOk) {
    CATALOG_CACHE.set(cacheKey, {
      expiresAt: Date.now() + CATALOG_TTL_MS,
      catalog,
    });
  }

  return catalog;
}

export function resolveAdStatusFromCatalog(
  adId: string | null | undefined,
  catalog: LiveMetaAccountAdsCatalog | null | undefined,
  fallbackEffectiveStatus?: string | null,
  fallbackStatus?: string | null,
): string {
  const cleanFallback =
    normStatus(fallbackEffectiveStatus) || normStatus(fallbackStatus) || "ACTIVE";
  if (!adId || isSyntheticCsvAdId(adId) || !catalog || !catalog.fetchedOk) {
    return cleanFallback;
  }
  const hit = catalog.ads.get(adId);
  if (hit) {
    return hit.effective_status;
  }
  if (catalog.complete) {
    return "DELETED";
  }
  return (
    normStatus(fallbackEffectiveStatus) || normStatus(fallbackStatus) || "PAUSED"
  );
}
