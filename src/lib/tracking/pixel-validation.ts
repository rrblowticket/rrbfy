import { parseAllowedDomains } from "@/lib/tracking/domains";
import { isValidDeliveryMode, type DeliveryMode } from "@/lib/tracking/universal-pixel";
import {
  CONNECTION_STATUS_LABELS,
  type PixelConnectionStatus,
} from "@/lib/tracking/pixel-status";

export { CONNECTION_STATUS_LABELS, type PixelConnectionStatus };

const PIXEL_ID_RE = /^\d{5,32}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SUPPORTED_IC_RULE_TYPES = [
  "contains_text",
  "url_contains",
  "css_selector",
  "s2s",
] as const;

export const SUPPORTED_LEAD_RULE_TYPES = [
  "form_submit",
  "url_contains",
  "css_selector",
  "custom_event",
] as const;

export const SUPPORTED_ATC_RULE_TYPES = [
  "css_selector",
  "contains_text",
  "url_contains",
  "custom_event",
] as const;

export const SUPPORTED_PURCHASE_SEND_MODES = [
  "approved_only",
  "all_sales",
] as const;

export const SUPPORTED_PURCHASE_VALUE_MODES = [
  "sale_value",
  "commission_only",
] as const;

export type ValidatedPixelInput = {
  name: string;
  pixelIds: string[];
  pixelIdString: string;
  dashboardId: string;
  adAccountId: string | null;
  allowedDomains: string[];
  deliveryMethod: DeliveryMode;
  status: "active" | "inactive";
  nickname: string | null;
  productName: string | null;
  leadEnabled: boolean;
  leadRuleType: (typeof SUPPORTED_LEAD_RULE_TYPES)[number];
  leadRuleValue: string | null;
  atcEnabled: boolean;
  atcRuleType: (typeof SUPPORTED_ATC_RULE_TYPES)[number];
  atcRuleValue: string | null;
  icEnabled: boolean;
  icRuleType: (typeof SUPPORTED_IC_RULE_TYPES)[number];
  icButtonText: string;
  purchaseSendMode: (typeof SUPPORTED_PURCHASE_SEND_MODES)[number];
  purchaseValueMode: (typeof SUPPORTED_PURCHASE_VALUE_MODES)[number];
  hasAccessTokenInput: boolean;
  accessToken: string | null;
  pixelCredentials: Array<{ pixel_id: string; access_token: string }>;
  clearTestEventCode: boolean;
  isDedicatedTest?: boolean;
};

export type PixelValidationResult =
  | { ok: true; value: ValidatedPixelInput }
  | { ok: false; error: string };

export function validatePixelPayload(
  body: Record<string, unknown>,
  options: { isUpdate: boolean },
): PixelValidationResult {
  const name = String(body.name ?? "").trim();
  if (!name || name.length > 120) {
    return { ok: false, error: "Informe um nome válido para o Pixel (até 120 caracteres)." };
  }

  const rawPixelId = String(body.pixel_id ?? "").trim();
  const splitIds = rawPixelId
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const pixelIds = Array.from(new Set(splitIds));

  if (pixelIds.length === 0 || pixelIds.length > 10) {
    return { ok: false, error: "Informe de 1 a 10 IDs numéricos válidos de Pixel Meta." };
  }
  const badId = pixelIds.find((id) => !PIXEL_ID_RE.test(id));
  if (badId) {
    return {
      ok: false,
      error: `ID de Pixel inválido ("${badId.slice(0, 32)}"). Use apenas dígitos (5 a 32 números).`,
    };
  }

  const dashboardId = String(body.dashboard_id ?? "").trim();
  if (!options.isUpdate && !UUID_RE.test(dashboardId)) {
    return {
      ok: false,
      error: "Dashboard inválido ou ausente. Selecione um dashboard válido antes de salvar o Pixel.",
    };
  }
  if (dashboardId && !UUID_RE.test(dashboardId)) {
    return { ok: false, error: "ID de dashboard inválido." };
  }

  const rawAdAccountId = String(body.ad_account_id ?? "").trim();
  if (rawAdAccountId && !UUID_RE.test(rawAdAccountId)) {
    return { ok: false, error: "ID da conta de anúncios inválido." };
  }

  const { domains: allowedDomains, invalid: invalidDomains } = parseAllowedDomains(
    body.allowed_domains,
  );
  if (invalidDomains.length > 0) {
    return {
      ok: false,
      error: `Domínio autorizado inválido: "${invalidDomains[0].slice(0, 60)}". Use apenas domínios públicos (ex.: suapagina.vercel.app), sem curingas (*).`,
    };
  }

  const rawDelivery = String(body.delivery_method ?? "both").trim();
  if (!isValidDeliveryMode(rawDelivery)) {
    return { ok: false, error: "Modo de envio inválido. Use navegador, servidor ou ambos." };
  }

  const rawStatus = String(body.status ?? "active").trim();
  if (rawStatus !== "active" && rawStatus !== "inactive") {
    return { ok: false, error: "Status do Pixel inválido." };
  }

  const icRuleType = String(body.ic_rule_type ?? "contains_text").trim();
  if (!(SUPPORTED_IC_RULE_TYPES as readonly string[]).includes(icRuleType)) {
    return { ok: false, error: "Regra de InitiateCheckout não suportada." };
  }

  const leadRuleType = String(body.lead_rule_type ?? "form_submit").trim();
  if (!(SUPPORTED_LEAD_RULE_TYPES as readonly string[]).includes(leadRuleType)) {
    return { ok: false, error: "Regra de Lead não suportada." };
  }

  const atcRuleType = String(body.atc_rule_type ?? "css_selector").trim();
  if (!(SUPPORTED_ATC_RULE_TYPES as readonly string[]).includes(atcRuleType)) {
    return { ok: false, error: "Regra de AddToCart não suportada." };
  }

  const purchaseSendMode = String(body.purchase_send_mode ?? "approved_only").trim();
  if (!(SUPPORTED_PURCHASE_SEND_MODES as readonly string[]).includes(purchaseSendMode)) {
    return { ok: false, error: "Modo de envio de Purchase inválido." };
  }

  const purchaseValueMode = String(body.purchase_value_mode ?? "sale_value").trim();
  if (!(SUPPORTED_PURCHASE_VALUE_MODES as readonly string[]).includes(purchaseValueMode)) {
    return { ok: false, error: "Modo de valor de Purchase inválido." };
  }

  const rawToken = typeof body.access_token === "string" ? body.access_token.trim() : "";
  const clearTestEventCode = Boolean(body.clear_test_event_code);

  const pixelCredentials: Array<{ pixel_id: string; access_token: string }> = [];
  if (Array.isArray(body.pixel_credentials)) {
    const allowedSet = new Set(pixelIds);
    const seenPid = new Set<string>();
    for (const item of body.pixel_credentials) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { pixel_id?: unknown; access_token?: unknown };
      const pid = typeof rec.pixel_id === "string" ? rec.pixel_id.trim() : "";
      const tok = typeof rec.access_token === "string" ? rec.access_token.trim() : "";
      if (!pid || !tok) continue;
      if (!PIXEL_ID_RE.test(pid) || !allowedSet.has(pid)) {
        return {
          ok: false,
          error: `Credencial individual informada para Pixel ID inválido ou fora desta configuração ("${pid.slice(0, 32)}").`,
        };
      }
      if (!seenPid.has(pid)) {
        seenPid.add(pid);
        pixelCredentials.push({ pixel_id: pid, access_token: tok });
      }
    }
  }

  const leadEnabled = Boolean(body.lead_enabled);
  const leadRuleValue = String(body.lead_rule_value ?? "").trim() || null;
  const atcEnabled = Boolean(body.atc_enabled);
  const atcRuleValue = String(body.atc_rule_value ?? "").trim() || null;

  return {
    ok: true,
    value: {
      name,
      pixelIds,
      pixelIdString: pixelIds.join(", "),
      dashboardId,
      adAccountId: rawAdAccountId || null,
      allowedDomains,
      deliveryMethod: rawDelivery,
      status: rawStatus,
      nickname: String(body.nickname ?? "").trim() || null,
      productName: String(body.product_name ?? "").trim() || null,
      leadEnabled,
      leadRuleType: leadRuleType as ValidatedPixelInput["leadRuleType"],
      leadRuleValue,
      atcEnabled,
      atcRuleType: atcRuleType as ValidatedPixelInput["atcRuleType"],
      atcRuleValue,
      icEnabled: body.ic_enabled !== false,
      icRuleType: icRuleType as ValidatedPixelInput["icRuleType"],
      icButtonText: String(body.ic_button_text ?? "QUERO APROVEITAR").trim() || "QUERO APROVEITAR",
      purchaseSendMode: purchaseSendMode as ValidatedPixelInput["purchaseSendMode"],
      purchaseValueMode: purchaseValueMode as ValidatedPixelInput["purchaseValueMode"],
      hasAccessTokenInput: Boolean(rawToken),
      accessToken: rawToken || null,
      pixelCredentials,
      clearTestEventCode,
      ...(typeof body.is_dedicated_test === "boolean"
        ? { isDedicatedTest: body.is_dedicated_test }
        : {}),
    },
  };
}

/**
 * Computes the honest operational state of a pixel config among the 7 defined states.
 * Never conflates "registered" with "validated".
 */
export function computePixelConnectionStatus(input: {
  status: string;
  deliveryMethod: string;
  hasToken: boolean;
  allowedDomains: string[];
  atcEnabled?: boolean;
  atcRuleType?: string | null;
  atcRuleValue?: string | null;
  tokenCheck?: "ok" | "auth_rejected" | "inconclusive" | "unavailable" | "not_checked";
  scriptDetected?: boolean;
  hasValidatedEvent?: boolean;
}): PixelConnectionStatus {
  if (input.status !== "active") return "inactive";

  const needsCapi = input.deliveryMethod !== "browser";
  if (needsCapi && input.tokenCheck === "auth_rejected") {
    return "invalid_token";
  }

  const missingToken = needsCapi && !input.hasToken;
  const missingDomains = needsCapi && input.allowedDomains.length === 0;
  const incompleteAtc =
    Boolean(input.atcEnabled) &&
    input.atcRuleType !== "custom_event" &&
    !input.atcRuleValue?.trim();

  if (missingToken || missingDomains || incompleteAtc) {
    return "incomplete";
  }

  if (input.hasValidatedEvent) return "validated";
  if (input.scriptDetected) return "script_installed";

  if (needsCapi && (input.tokenCheck === "unavailable" || input.tokenCheck === "inconclusive")) {
    return "pending";
  }

  if (needsCapi && input.tokenCheck === "not_checked") {
    return "pending";
  }

  return "registered";
}
