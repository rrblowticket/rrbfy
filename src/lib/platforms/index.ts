import type {
  AdAccount,
  DateRange,
  MetricRow,
  PlatformId,
  PlatformLevel,
} from "@/lib/types/analytics";

/**
 * Contract every ad platform connector implements.
 * Etapa 2: implement `metaConnector` against the Meta Marketing API
 * (Graph API /act_{id}/insights) and register it in `CONNECTORS`.
 */
export interface PlatformConnector {
  id: PlatformId;
  listAdAccounts(accessToken: string): Promise<AdAccount[]>;
  getRows(params: {
    accessToken: string;
    adAccountIds: string[];
    level: PlatformLevel;
    range: DateRange;
  }): Promise<MetricRow[]>;
  setStatus?(params: {
    accessToken: string;
    level: Exclude<PlatformLevel, "accounts">;
    externalId: string;
    status: "active" | "paused";
  }): Promise<void>;
}

export type PlatformInfo = {
  id: PlatformId;
  name: string;
  /** Label used by the platform for the 2nd/3rd levels */
  levels: Record<PlatformLevel, string>;
  /** Whether the API connector is already implemented */
  connectorReady: boolean;
  color: string;
};

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  meta: {
    id: "meta",
    name: "Meta",
    levels: { accounts: "Contas", campaigns: "Campanhas", adsets: "Conjuntos", ads: "Anúncios" },
    connectorReady: false,
    color: "#2563EB",
  },
  google: {
    id: "google",
    name: "Google",
    levels: { accounts: "Contas", campaigns: "Campanhas", adsets: "Grupos de anúncios", ads: "Anúncios" },
    connectorReady: false,
    color: "#F59E0B",
  },
  kwai: {
    id: "kwai",
    name: "Kwai",
    levels: { accounts: "Contas", campaigns: "Campanhas", adsets: "Conjuntos", ads: "Anúncios" },
    connectorReady: false,
    color: "#F97316",
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    levels: { accounts: "Contas", campaigns: "Campanhas", adsets: "Grupos de anúncios", ads: "Anúncios" },
    connectorReady: false,
    color: "#21FFA2",
  },
  taboola: {
    id: "taboola",
    name: "Taboola",
    levels: { accounts: "Contas", campaigns: "Campanhas", adsets: "Itens", ads: "Anúncios" },
    connectorReady: false,
    color: "#9896DC",
  },
};

/** Registered connectors. Empty until Etapa 2. */
export const CONNECTORS: Partial<Record<PlatformId, PlatformConnector>> = {};
