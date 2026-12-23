export type OperationalStatusClassification = {
  effectiveStatus: string;
  isActive: boolean;
  isPaused: boolean;
  isArchived: boolean;
  labelPtBr: string;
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
};

export type LiveMetaAccountAdsCatalog = {
  fetchedOk: boolean;
  complete: boolean;
  ads: Map<string, LiveMetaAdEnrichment>;
  adsets: Map<string, string>;
  campaigns: Map<string, string>;
};

type MetaAdGraphNode = {
  id?: string;
  name?: string;
  effective_status?: string;
  status?: string;
  updated_time?: string;
  adset?: {
    id?: string;
    effective_status?: string;
    status?: string;
    daily_budget?: string;
    lifetime_budget?: string;
  };
  campaign?: {
    id?: string;
    effective_status?: string;
    status?: string;
    daily_budget?: string;
    lifetime_budget?: string;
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

function emptyCatalog(): LiveMetaAccountAdsCatalog {
  return {
    fetchedOk: false,
    complete: false,
    ads: new Map(),
    adsets: new Map(),
    campaigns: new Map(),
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

  const campBudgetCents = Number(
    ad.campaign?.daily_budget ?? ad.campaign?.lifetime_budget ?? 0,
  );
  const adsetBudgetCents = Number(
    ad.adset?.daily_budget ?? ad.adset?.lifetime_budget ?? 0,
  );
  let budgetType: "CBO" | "ABO" | null = null;
  let budget = 0;
  if (Number.isFinite(campBudgetCents) && campBudgetCents > 0) {
    budgetType = "CBO";
    budget = Math.round(campBudgetCents) / 100;
  } else if (Number.isFinite(adsetBudgetCents) && adsetBudgetCents > 0) {
    budgetType = "ABO";
    budget = Math.round(adsetBudgetCents) / 100;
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
    if (!res.ok) return { ok: false };
    const json = (await res.json()) as {
      data?: MetaAdGraphNode[];
      paging?: { next?: string };
      error?: { message?: string };
    };
    if (json.error || !Array.isArray(json.data)) return { ok: false };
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

  const cacheKey = `${cleanId}:${token.slice(-8)}`;
  if (!opts?.forceRefresh) {
    const cached = CATALOG_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.catalog;
    }
  }

  const timeoutMs = opts?.timeoutMs ?? 6000;
  const fields =
    "id,name,effective_status,status,updated_time,adset{id,effective_status,status,daily_budget,lifetime_budget},campaign{id,effective_status,status,daily_budget,lifetime_budget},creative{id,thumbnail_url,image_url,video_id,object_story_spec}";

  const ads = new Map<string, LiveMetaAdEnrichment>();
  const adsets = new Map<string, string>();
  const campaigns = new Map<string, string>();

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
      if (fetchedAnyPageOk) abortedMidPagination = true;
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
      }
    }

    nextUrl = page.paging?.next ?? null;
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
