export type MetaObjectLevel = "campaign" | "adset" | "ad";
export type MetaBudgetPeriod = "daily" | "lifetime";
export type MetaBudgetStrategy = "CBO" | "ABO" | "unknown";

export type MetaBudgetInspection = {
  objectType: MetaObjectLevel;
  objectId: string;
  objectName: string;
  accountId: string;
  currency: string;
  configuredStatus: string;
  effectiveStatus: string;
  strategy: MetaBudgetStrategy;
  budgetPeriod: MetaBudgetPeriod | null;
  currentBudgetMinor: number | null;
  currentBudgetMajor: number | null;
  editable: boolean;
  reason: string | null;
  parentCampaignId?: string | null;
  parentCampaignName?: string | null;
  parentBudgetPeriod?: MetaBudgetPeriod | null;
  parentBudgetMajor?: number | null;
};

export type MetaCreativeSummary = {
  adId: string;
  creativeId: string | null;
  kind: "image" | "video" | "carousel" | "unknown";
  thumbnailUrl: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  primaryText: string | null;
  headline: string | null;
  description: string | null;
  carouselItems: Array<{
    imageUrl: string | null;
    title: string | null;
    description: string | null;
  }>;
  unavailableReason: string | null;
};

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "CLP", "VND", "PYG"]);

export function getCurrencyFactor(currency: string | null | undefined): number {
  const code = String(currency || "BRL").trim().toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(code) ? 1 : 100;
}

export function minorToMajorBudget(
  rawMinor: string | number | null | undefined,
  currency: string | null | undefined,
): number | null {
  if (rawMinor === null || rawMinor === undefined || rawMinor === "") return null;
  const n = Number(rawMinor);
  if (!Number.isFinite(n) || n <= 0) return null;
  const factor = getCurrencyFactor(currency);
  return Math.round((n / factor) * 100) / 100;
}

export function majorToMinorBudget(
  major: number,
  currency: string | null | undefined,
): number {
  const factor = getCurrencyFactor(currency);
  return Math.round(major * factor);
}

export function formatMoneyForCurrency(
  amount: number | null | undefined,
  currency = "BRL",
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  const code = String(currency || "BRL").trim().toUpperCase();
  try {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: code,
      minimumFractionDigits: ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2,
      maximumFractionDigits: ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2,
    }).format(amount);
  } catch {
    return `R$ ${amount.toFixed(2).replace(".", ",")}`;
  }
}

export function computeBudgetDiff(currentMajor: number, nextMajor: number): {
  absDiff: number;
  pctDiff: number | null;
} {
  const absDiff = Math.round((nextMajor - currentMajor) * 100) / 100;
  const pctDiff =
    currentMajor > 0
      ? Math.round(((nextMajor - currentMajor) / currentMajor) * 1000) / 10
      : null;
  return { absDiff, pctDiff };
}

export function formatEffectiveStatusPtBr(
  effectiveStatus: string | null | undefined,
  configuredStatus?: string | null | undefined,
): { label: string; isDelivering: boolean; isPaused: boolean; hasIssue: boolean } {
  const eff = String(effectiveStatus || configuredStatus || "").trim().toUpperCase();
  if (eff === "ACTIVE") {
    return { label: "Ativo (em veiculação)", isDelivering: true, isPaused: false, hasIssue: false };
  }
  if (eff === "PAUSED") {
    return { label: "Pausado", isDelivering: false, isPaused: true, hasIssue: false };
  }
  if (eff === "CAMPAIGN_PAUSED") {
    return {
      label: "Inativo (campanha pausada)",
      isDelivering: false,
      isPaused: true,
      hasIssue: false,
    };
  }
  if (eff === "ADSET_PAUSED") {
    return {
      label: "Inativo (conjunto pausado)",
      isDelivering: false,
      isPaused: true,
      hasIssue: false,
    };
  }
  if (eff === "IN_PROCESS" || eff === "PENDING_REVIEW") {
    return { label: "Em análise", isDelivering: false, isPaused: false, hasIssue: true };
  }
  if (eff === "DISAPPROVED" || eff === "WITH_ISSUES" || eff === "PENDING_BILLING_INFO") {
    return { label: "Com problema de entrega", isDelivering: false, isPaused: false, hasIssue: true };
  }
  if (eff === "ARCHIVED" || eff === "DELETED") {
    return { label: "Arquivado", isDelivering: false, isPaused: true, hasIssue: false };
  }
  return {
    label: eff || "Indefinido",
    isDelivering: false,
    isPaused: false,
    hasIssue: false,
  };
}

/**
 * Determines accurately whether budget is managed at Campaign level (CBO)
 * or Ad Set level (ABO) from official Meta Graph API fields.
 * Never assumes CBO/ABO blindly and never allows editing a missing budget level.
 */
export function resolveMetaBudgetOwnership(input: {
  objectType: MetaObjectLevel;
  objectId: string;
  objectName: string;
  accountId: string;
  currency: string;
  configuredStatus: string;
  effectiveStatus: string;
  dailyBudget?: string | number | null;
  lifetimeBudget?: string | number | null;
  parentCampaign?: {
    id: string;
    name: string;
    dailyBudget?: string | number | null;
    lifetimeBudget?: string | number | null;
  } | null;
}): MetaBudgetInspection {
  const currency = String(input.currency || "BRL").trim().toUpperCase();
  const daily = minorToMajorBudget(input.dailyBudget, currency);
  const lifetime = minorToMajorBudget(input.lifetimeBudget, currency);

  if (input.objectType === "ad") {
    return {
      objectType: "ad",
      objectId: input.objectId,
      objectName: input.objectName,
      accountId: input.accountId,
      currency,
      configuredStatus: input.configuredStatus,
      effectiveStatus: input.effectiveStatus,
      strategy: "unknown",
      budgetPeriod: null,
      currentBudgetMinor: null,
      currentBudgetMajor: null,
      editable: false,
      reason: "Anúncios não possuem orçamento próprio; edite no nível de campanha (CBO) ou conjunto (ABO).",
    };
  }

  if (input.objectType === "campaign") {
    if (daily !== null) {
      return {
        objectType: "campaign",
        objectId: input.objectId,
        objectName: input.objectName,
        accountId: input.accountId,
        currency,
        configuredStatus: input.configuredStatus,
        effectiveStatus: input.effectiveStatus,
        strategy: "CBO",
        budgetPeriod: "daily",
        currentBudgetMinor: Number(input.dailyBudget),
        currentBudgetMajor: daily,
        editable: true,
        reason: null,
      };
    }
    if (lifetime !== null) {
      return {
        objectType: "campaign",
        objectId: input.objectId,
        objectName: input.objectName,
        accountId: input.accountId,
        currency,
        configuredStatus: input.configuredStatus,
        effectiveStatus: input.effectiveStatus,
        strategy: "CBO",
        budgetPeriod: "lifetime",
        currentBudgetMinor: Number(input.lifetimeBudget),
        currentBudgetMajor: lifetime,
        editable: true,
        reason: null,
      };
    }
    return {
      objectType: "campaign",
      objectId: input.objectId,
      objectName: input.objectName,
      accountId: input.accountId,
      currency,
      configuredStatus: input.configuredStatus,
      effectiveStatus: input.effectiveStatus,
      strategy: "ABO",
      budgetPeriod: null,
      currentBudgetMinor: null,
      currentBudgetMajor: null,
      editable: false,
      reason: "Orçamento gerenciado nos conjuntos de anúncios (ABO). Edite diretamente em cada conjunto.",
    };
  }

  // Ad Set level
  const parentDaily = minorToMajorBudget(input.parentCampaign?.dailyBudget, currency);
  const parentLifetime = minorToMajorBudget(input.parentCampaign?.lifetimeBudget, currency);
  if (parentDaily !== null || parentLifetime !== null) {
    return {
      objectType: "adset",
      objectId: input.objectId,
      objectName: input.objectName,
      accountId: input.accountId,
      currency,
      configuredStatus: input.configuredStatus,
      effectiveStatus: input.effectiveStatus,
      strategy: "CBO",
      budgetPeriod: null,
      currentBudgetMinor: null,
      currentBudgetMajor: null,
      editable: false,
      reason: "Orçamento gerenciado pela campanha (CBO). Edite diretamente na campanha.",
      parentCampaignId: input.parentCampaign?.id ?? null,
      parentCampaignName: input.parentCampaign?.name ?? null,
      parentBudgetPeriod: parentDaily !== null ? "daily" : "lifetime",
      parentBudgetMajor: parentDaily ?? parentLifetime,
    };
  }

  if (daily !== null) {
    return {
      objectType: "adset",
      objectId: input.objectId,
      objectName: input.objectName,
      accountId: input.accountId,
      currency,
      configuredStatus: input.configuredStatus,
      effectiveStatus: input.effectiveStatus,
      strategy: "ABO",
      budgetPeriod: "daily",
      currentBudgetMinor: Number(input.dailyBudget),
      currentBudgetMajor: daily,
      editable: true,
      reason: null,
    };
  }
  if (lifetime !== null) {
    return {
      objectType: "adset",
      objectId: input.objectId,
      objectName: input.objectName,
      accountId: input.accountId,
      currency,
      configuredStatus: input.configuredStatus,
      effectiveStatus: input.effectiveStatus,
      strategy: "ABO",
      budgetPeriod: "lifetime",
      currentBudgetMinor: Number(input.lifetimeBudget),
      currentBudgetMajor: lifetime,
      editable: true,
      reason: null,
    };
  }

  return {
    objectType: "adset",
    objectId: input.objectId,
    objectName: input.objectName,
    accountId: input.accountId,
    currency,
    configuredStatus: input.configuredStatus,
    effectiveStatus: input.effectiveStatus,
    strategy: "unknown",
    budgetPeriod: null,
    currentBudgetMinor: null,
    currentBudgetMajor: null,
    editable: false,
    reason: "Não foi possível identificar o nível de orçamento com segurança. Edição indisponível.",
  };
}

export function parseMetaCreativeSummary(
  adId: string,
  rawCreative: Record<string, unknown> | null | undefined,
): MetaCreativeSummary {
  if (!rawCreative || typeof rawCreative !== "object") {
    return {
      adId,
      creativeId: null,
      kind: "unknown",
      thumbnailUrl: null,
      imageUrl: null,
      videoUrl: null,
      primaryText: null,
      headline: null,
      description: null,
      carouselItems: [],
      unavailableReason: "Criativo indisponível ou removido na Meta.",
    };
  }

  const str = (v: unknown): string | null =>
    typeof v === "string" && v.trim() ? v.trim() : null;

  const spec = (rawCreative.object_story_spec ?? {}) as Record<string, unknown>;
  const linkData = (spec.link_data ?? {}) as Record<string, unknown>;
  const videoData = (spec.video_data ?? {}) as Record<string, unknown>;
  const childAttachments = Array.isArray(linkData.child_attachments)
    ? (linkData.child_attachments as Array<Record<string, unknown>>)
    : [];

  const carouselItems = childAttachments.map((item) => ({
    imageUrl: str(item.picture) ?? str(item.image_url),
    title: str(item.name),
    description: str(item.description),
  }));

  const hasVideo = Boolean(str(videoData.video_id) || str(rawCreative.video_id));
  const hasCarousel = carouselItems.length >= 2;
  const thumbnailUrl = str(rawCreative.thumbnail_url) ?? str(videoData.image_url);
  const imageUrl =
    str(rawCreative.image_url) ?? str(linkData.picture) ?? thumbnailUrl;
  const primaryText =
    str(rawCreative.body) ?? str(linkData.message) ?? str(videoData.message);
  const headline =
    str(rawCreative.title) ?? str(linkData.name) ?? str(videoData.title);
  const description =
    str(linkData.description) ?? str(videoData.link_description) ?? null;

  const kind: MetaCreativeSummary["kind"] = hasCarousel
    ? "carousel"
    : hasVideo
      ? "video"
      : imageUrl || thumbnailUrl
        ? "image"
        : "unknown";

  return {
    adId,
    creativeId: str(rawCreative.id),
    kind,
    thumbnailUrl,
    imageUrl,
    videoUrl: null, // Loaded only when permitted and never autoplayed
    primaryText,
    headline,
    description,
    carouselItems,
    unavailableReason:
      kind === "unknown" && !primaryText && !headline
        ? "Criativo sem mídia ou texto acessível para esta conta."
        : null,
  };
}
