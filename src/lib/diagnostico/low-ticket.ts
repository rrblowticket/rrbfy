import { roundMoney } from "./math";
import { defaultIntelligenceSettings, validIntelligenceSettings, type IntelligenceSettings } from "./intelligence-config";
import { validDecisionSettings, type DecisionSettings } from "./decision/decision-config";
import type { ProductFinancialProfileInput } from "./types";

export const LOW_TICKET_DEFAULTS = { cpv: 5, cpi: 25, cpaIdeal: 35, cpaAcceptable: 50, cpaAttention: 65, adsetBudget: 45 } as const;
export type LowTicketRates = Record<keyof typeof LOW_TICKET_DEFAULTS, number>;
export type LowTicketSettings = {
  price: number | null;
  estimatedTicket: number | null;
  source: "manual" | "observed";
  receiptMode: "net" | "commission" | "fees";
  receiptPercent: number;
  minOrders: number;
  platform: string;
  rates: LowTicketRates;
  intelligence?: IntelligenceSettings;
  decision?: DecisionSettings;
};
export const DEFAULT_LOW_TICKET: LowTicketSettings = {
  price: null, estimatedTicket: null, source: "manual", receiptMode: "net",
  receiptPercent: 100, minOrders: 10, platform: "Hotmart", rates: { ...LOW_TICKET_DEFAULTS },
};
export const campaignProfileKey = (campaign: string) => "campaign:" + campaign;
export const campaignIdFromProfile = (profile: Pick<ProductFinancialProfileInput, "productKey">) =>
  profile.productKey.startsWith("campaign:") ? profile.productKey.slice(9) : null;
const positive = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
const percent = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100;
export function validLowTicket(value: unknown): value is LowTicketSettings {
  if (!value || typeof value !== "object") return false;
  const v = value as LowTicketSettings;
  return (v.price === null || positive(v.price)) && (v.estimatedTicket === null || positive(v.estimatedTicket)) &&
    ["manual", "observed"].includes(v.source) && ["net", "commission", "fees"].includes(v.receiptMode) &&
    percent(v.receiptPercent) && Number.isInteger(v.minOrders) && v.minOrders >= 1 && v.minOrders <= 100000 &&
    typeof v.platform === "string" && v.platform.trim().length > 0 && v.platform.length <= 80 &&
    !!v.rates && Object.keys(LOW_TICKET_DEFAULTS).every(k => percent(v.rates[k as keyof LowTicketRates]) && v.rates[k as keyof LowTicketRates] > 0) &&
    v.rates.cpaIdeal <= v.rates.cpaAcceptable && v.rates.cpaAcceptable <= v.rates.cpaAttention &&
    (v.intelligence === undefined || validIntelligenceSettings(v.intelligence, v.rates.cpv, v.rates.cpi)) &&
    (v.decision === undefined || validDecisionSettings(v.decision));
}
export function lowTicketInputs(profile: ProductFinancialProfileInput, orders: number, gross: number | null, net: number | null) {
  const config = profile.benchmarks.lowTicket;
  if (!validLowTicket(config)) return null;
  const observed = config.source === "observed" && orders >= config.minOrders && positive(gross) && typeof net === "number" && Number.isFinite(net) && net >= 0;
  const ticket = observed ? gross : config.estimatedTicket ?? config.price;
  const receipt = observed ? net : config.receiptMode === "net" ? profile.netRevenuePerOrder :
    ticket === null ? null : ticket * (config.receiptMode === "fees" ? 1 - config.receiptPercent / 100 : config.receiptPercent / 100);
  const amounts = Object.fromEntries(Object.entries(config.rates).map(([k, v]) => [k, ticket === null ? null : roundMoney(ticket * v / 100)])) as Record<keyof LowTicketRates, number | null>;
  return { ticket, receipt, amounts, observed };
}
export function selectCampaignProfile(
  profiles: ProductFinancialProfileInput[], selectedCampaign: string, exact: boolean, fallback: ProductFinancialProfileInput, selectedLegacyKey?: string,
) {
  if (exact && /^\d+$/.test(selectedCampaign)) {
    const key = campaignProfileKey(selectedCampaign);
    return profiles.find(p => p.productKey === key) ?? { ...fallback, productKey: key, productName: "Oferta da campanha", benchmarks: { ...fallback.benchmarks, lowTicket: { ...DEFAULT_LOW_TICKET, rates: { ...LOW_TICKET_DEFAULTS } } } };
  }
  return profiles.find(p => p.productKey === selectedLegacyKey && !campaignIdFromProfile(p)) ?? profiles.find(p => p.productKey === "default") ?? profiles.find(p => !campaignIdFromProfile(p)) ?? fallback;
}

/** Old saved profiles use defaults; invalid persisted JSON is not silently treated as healthy. */
export function resolveIntelligenceSettings(profile: ProductFinancialProfileInput): IntelligenceSettings | null {
  const cfg = profile.benchmarks.lowTicket;
  if (!validLowTicket(cfg)) return null;
  return cfg.intelligence ?? defaultIntelligenceSettings(cfg.rates.cpv);
}
