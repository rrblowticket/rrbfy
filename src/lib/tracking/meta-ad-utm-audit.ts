import { resolveEffectiveMetaAdStatus } from "@/lib/meta/ad-status";

export type MetaAdGraphCreativeNode = {
  id: string;
  name?: string;
  effective_status?: string;
  status?: string;
  campaign?: {
    id?: string;
    name?: string;
    effective_status?: string;
  };
  adset?: {
    id?: string;
    name?: string;
    effective_status?: string;
  };
  creative?: {
    id?: string;
    name?: string;
    url_tags?: string;
    object_story_spec?: {
      video_data?: {
        call_to_action?: {
          value?: {
            link?: string;
          };
        };
      };
      link_data?: {
        link?: string;
        call_to_action?: {
          value?: {
            link?: string;
          };
        };
        child_attachments?: Array<{
          link?: string;
          call_to_action?: {
            value?: {
              link?: string;
            };
          };
        }>;
      };
      photo_data?: {
        call_to_action?: {
          value?: {
            link?: string;
          };
        };
      };
    };
    asset_feed_spec?: {
      link_urls?: Array<{
        website_url?: string;
      }>;
    };
  };
};

export type AdUtmAuditItem = {
  adId: string;
  adName: string;
  campaignName: string | null;
  effectiveStatus: string;
  hadDelivery: boolean;
  destinationHost: string | null;
  destinationKind: "external_site" | "direct_checkout" | "messaging_or_social" | "missing_link";
  hasUrlTagsField: boolean;
  hasAllRequiredUtms: boolean;
  missingParams: string[];
  hasDynamicIdMacros: boolean;
  hasLeadingQuestionMarkInTags: boolean;
  hasSingleBraceMacroTypo: boolean;
  status: "ok" | "warning" | "error";
  diagnosisPtBr: string;
};

const REQUIRED_UTMS = ["utm_source", "utm_campaign", "utm_medium", "utm_content"] as const;

function collectCandidateUrls(ad: MetaAdGraphCreativeNode): string[] {
  const creative = ad.creative;
  if (!creative) return [];
  const raw: Array<string | undefined> = [
    creative.object_story_spec?.video_data?.call_to_action?.value?.link,
    creative.object_story_spec?.link_data?.link,
    creative.object_story_spec?.link_data?.call_to_action?.value?.link,
    creative.object_story_spec?.photo_data?.call_to_action?.value?.link,
  ];
  const children = creative.object_story_spec?.link_data?.child_attachments;
  if (Array.isArray(children)) {
    for (const ch of children) {
      raw.push(ch?.link, ch?.call_to_action?.value?.link);
    }
  }
  const feedUrls = creative.asset_feed_spec?.link_urls;
  if (Array.isArray(feedUrls)) {
    for (const u of feedUrls) {
      raw.push(u?.website_url);
    }
  }

  return raw
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => /^https?:\/\//i.test(v));
}

function classifyDestinationHost(
  host: string | null,
): AdUtmAuditItem["destinationKind"] {
  if (!host) return "missing_link";
  const h = host.toLowerCase();
  if (
    /(?:^|\.)(?:wa\.me|whatsapp\.com|instagram\.com|facebook\.com|fb\.com|m\.me)$/.test(h)
  ) {
    return "messaging_or_social";
  }
  if (
    /(?:^|\.)(?:hotmart\.com|kiwify\.com\.br|cakto\.com\.br|kirvano\.com)$/.test(h)
  ) {
    return "direct_checkout";
  }
  return "external_site";
}

function parseParamsInto(rawQuery: string, target: Map<string, string>) {
  const cleaned = rawQuery.trim().replace(/^[?&]+/, "");
  if (!cleaned) return;
  try {
    const sp = new URLSearchParams(cleaned);
    for (const [k, v] of sp.entries()) {
      const key = k.trim();
      if (key && v.trim()) {
        target.set(key.toLowerCase(), v.trim());
      }
    }
  } catch {
    for (const seg of cleaned.split("&")) {
      const eq = seg.indexOf("=");
      if (eq <= 0) continue;
      const k = seg.slice(0, eq).trim().toLowerCase();
      const v = seg.slice(eq + 1).trim();
      if (k && v) target.set(k, v);
    }
  }
}

export function auditMetaAdNode(
  ad: MetaAdGraphCreativeNode,
  hadDelivery: boolean,
): AdUtmAuditItem {
  const effectiveStatus = resolveEffectiveMetaAdStatus({
    adEffectiveStatus: ad.effective_status,
    adStatus: ad.status,
    adsetEffectiveStatus: ad.adset?.effective_status,
    campaignEffectiveStatus: ad.campaign?.effective_status,
  });
  const candidates = collectCandidateUrls(ad);
  const primaryLink = candidates[0] ?? null;

  let destinationHost: string | null = null;
  if (primaryLink) {
    try {
      destinationHost = new URL(primaryLink).hostname;
    } catch {
      destinationHost = null;
    }
  }
  const destinationKind = classifyDestinationHost(destinationHost);

  const urlTags = String(ad.creative?.url_tags ?? "").trim();
  const hasUrlTagsField = urlTags.length > 0;
  const hasLeadingQuestionMarkInTags = urlTags.startsWith("?");

  const params = new Map<string, string>();
  if (primaryLink) {
    try {
      const parsedUrl = new URL(primaryLink);
      parseParamsInto(parsedUrl.search, params);
    } catch {
      /* ignore invalid link */
    }
  }
  if (urlTags) {
    parseParamsInto(urlTags, params);
  }

  const missingParams = REQUIRED_UTMS.filter((k) => !params.has(k));
  const hasAllRequiredUtms = missingParams.length === 0;

  const combinedText = `${urlTags} ${primaryLink ?? ""}`.replace(/\{\{[^}]*\}\}/g, "");
  const hasSingleBraceMacroTypo =
    /\{(?:campaign|adset|ad|placement|site_source_name)[^}]*\}/i.test(combinedText);

  const campVal = params.get("utm_campaign") ?? "";
  const medVal = params.get("utm_medium") ?? "";
  const contVal = params.get("utm_content") ?? "";

  const hasDynamicIdMacros =
    (/\{\{\s*campaign\.id\s*\}\}|(?:^|\|)\d{8,}$/i.test(campVal) ||
      /\{\{\s*campaign\.id\s*\}\}/i.test(campVal)) &&
    (/\{\{\s*adset\.id\s*\}\}|(?:^|\|)\d{8,}$/i.test(medVal) ||
      /\{\{\s*adset\.id\s*\}\}/i.test(medVal)) &&
    (/\{\{\s*ad\.id\s*\}\}|(?:^|\|)\d{8,}$/i.test(contVal) ||
      /\{\{\s*ad\.id\s*\}\}/i.test(contVal));

  let status: AdUtmAuditItem["status"] = "ok";
  let diagnosisPtBr = "Parâmetros de URL e macros dinâmicas configurados corretamente.";

  if (destinationKind === "messaging_or_social") {
    status = "warning";
    diagnosisPtBr =
      "Destino é WhatsApp/rede social (sem página de vendas externa para repassar UTMs automaticamente).";
  } else if (destinationKind === "missing_link" && !hasAllRequiredUtms) {
    status = "warning";
    diagnosisPtBr =
      "Link externo não exposto pelo criativo ou publicação existente sem Parâmetros de URL.";
  } else if (hasLeadingQuestionMarkInTags) {
    status = "error";
    diagnosisPtBr =
      "Campo 'Parâmetros de URL' começa com '?'. Isso gera '??utm_source' no clique e impede a leitura das UTMs na página.";
  } else if (missingParams.length > 0) {
    status = "error";
    diagnosisPtBr = hasUrlTagsField
      ? `Faltam parâmetros obrigatórios: ${missingParams.join(", ")}.`
      : "Campo 'Parâmetros de URL' vazio neste anúncio (cliques chegam apenas com fbclid, sem UTMs).";
  } else if (hasSingleBraceMacroTypo) {
    status = "error";
    diagnosisPtBr =
      "Macro dinâmica com chave simples '{...}' detectada — o Meta exige chaves duplas '{{campaign.id}}'.";
  } else if (
    destinationKind === "direct_checkout" &&
    !params.has("xcod") &&
    !params.has("sck")
  ) {
    status = "warning";
    diagnosisPtBr =
      "Anúncio aponta direto para o checkout sem passar pela página de vendas; inclua &xcod=... nos Parâmetros de URL.";
  } else if (!hasDynamicIdMacros) {
    status = "warning";
    diagnosisPtBr =
      "UTMs presentes, mas sem IDs dinâmicos (|{{campaign.id}}, |{{adset.id}}, |{{ad.id}}).";
  }

  return {
    adId: String(ad.id),
    adName: String(ad.name ?? ad.id),
    campaignName: ad.campaign?.name ? String(ad.campaign.name) : null,
    effectiveStatus,
    hadDelivery,
    destinationHost,
    destinationKind,
    hasUrlTagsField,
    hasAllRequiredUtms,
    missingParams: [...missingParams],
    hasDynamicIdMacros,
    hasLeadingQuestionMarkInTags,
    hasSingleBraceMacroTypo,
    status,
    diagnosisPtBr,
  };
}
