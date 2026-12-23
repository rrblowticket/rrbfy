import type { MetaLevel } from "@/lib/data/meta";

export type MetaColumnId =
  | "cardCycle"
  | "creditCard"
  | "accountStatus"
  | "accountTotalSpent"
  | "budget"
  | "lastUpdatedAt"
  | "sales"
  | "cpa"
  | "productCosts"
  | "conversations"
  | "costPerConversation"
  | "individualSales"
  | "spend"
  | "revenue"
  | "profit"
  | "roas"
  | "margin"
  | "roi"
  | "ic"
  | "cpi"
  | "cpc"
  | "ctr"
  | "cpm"
  | "impressions"
  | "linkClicks"
  | "pageViews"
  | "costPerPageView"
  | "reach"
  | "frequency"
  | "bidCap"
  | "minSpend"
  | "maxSpend";

export type MetaColumnDef = {
  id: MetaColumnId;
  header: string;
  modalLabel: string;
  pillLabel: string;
  tooltip?: string;
  align?: "left" | "center" | "right";
  minWidth?: number;
};

export type MetaAdvancedSettings = {
  ignoreUnselected: boolean;
  defaultStatus: "all" | "active" | "paused" | "with_issues";
};

export const DEFAULT_META_ADVANCED_SETTINGS: MetaAdvancedSettings = {
  ignoreUnselected: false,
  defaultStatus: "all",
};

/** Exact order from UTMfy Anexos 4–6 (20 default scrollable columns) */
export const DEFAULT_CAMPAIGN_COLUMNS: MetaColumnId[] = [
  "budget",
  "lastUpdatedAt",
  "sales",
  "cpa",
  "spend",
  "revenue",
  "profit",
  "roas",
  "margin",
  "roi",
  "ic",
  "cpi",
  "cpc",
  "ctr",
  "cpm",
  "impressions",
  "linkClicks",
  "bidCap",
  "minSpend",
  "maxSpend",
];

/** On the "Contas" tab, UTMfy prepends the 4 account-level columns from Anexo 7 */
export const DEFAULT_ACCOUNT_COLUMNS: MetaColumnId[] = [
  "cardCycle",
  "creditCard",
  "accountStatus",
  "accountTotalSpent",
  ...DEFAULT_CAMPAIGN_COLUMNS,
];

export const DEFAULT_VISIBLE_COLUMNS_BY_LEVEL: Record<MetaLevel, MetaColumnId[]> = {
  accounts: DEFAULT_ACCOUNT_COLUMNS,
  campaigns: DEFAULT_CAMPAIGN_COLUMNS,
  adsets: DEFAULT_CAMPAIGN_COLUMNS,
  ads: DEFAULT_CAMPAIGN_COLUMNS,
};

/** Exact catalog matching UTMfy Anexos 4–7 (left modal order mirrors Anexo 7) */
export const META_COLUMNS: MetaColumnDef[] = [
  {
    id: "cardCycle",
    header: "CICLO",
    modalLabel: "[Ciclo] - Ciclo do cartão",
    pillLabel: "Ciclo do cartão",
    tooltip: "Valor do ciclo atual de cobrança do cartão na Meta.",
    align: "right",
    minWidth: 112,
  },
  {
    id: "creditCard",
    header: "CARTÃO",
    modalLabel: "[Cartão] - Cartão de crédito",
    pillLabel: "Cartão de crédito",
    tooltip: "Forma de pagamento principal vinculada à conta de anúncios.",
    align: "left",
    minWidth: 150,
  },
  {
    id: "accountStatus",
    header: "STATUS DA CONTA",
    modalLabel: "Status da conta",
    pillLabel: "Status da conta",
    tooltip: "Situação operacional retornada pela API da Meta.",
    align: "center",
    minWidth: 138,
  },
  {
    id: "accountTotalSpent",
    header: "TOTAL GASTO",
    modalLabel: "[Total gasto] - Total gasto na conta",
    pillLabel: "Total gasto na conta",
    tooltip: "Valor histórico total gasto na conta de anúncios.",
    align: "right",
    minWidth: 130,
  },
  {
    id: "budget",
    header: "ORÇAMENTO",
    modalLabel: "Orçamento",
    pillLabel: "Orçamento",
    tooltip: "Orçamento diário ou vitalício configurado na Meta.",
    align: "right",
    minWidth: 118,
  },
  {
    id: "lastUpdatedAt",
    header: "ÚLT. ATUALIZAÇÃO",
    modalLabel: "Última Atualização",
    pillLabel: "Última Atualização",
    tooltip: "Última atualização de estrutura ou sincronização recebida.",
    align: "right",
    minWidth: 150,
  },
  {
    id: "cpa",
    header: "CPA",
    modalLabel: "CPA",
    pillLabel: "CPA",
    tooltip: "Custo por Aquisição (Gastos ÷ Vendas).",
    align: "right",
    minWidth: 102,
  },
  {
    id: "productCosts",
    header: "CUSTO PROD.",
    modalLabel: "Custos de Produto",
    pillLabel: "Custos de Produto",
    tooltip: "Custos de produto cadastrados em Taxas / Despesas.",
    align: "right",
    minWidth: 118,
  },
  {
    id: "conversations",
    header: "CONVERSAS",
    modalLabel: "[Conversas] - Conversas Iniciadas",
    pillLabel: "Conversas Iniciadas",
    tooltip: "Conversas iniciadas reportadas pela Meta.",
    align: "right",
    minWidth: 112,
  },
  {
    id: "costPerConversation",
    header: "CUSTO / CONV.",
    modalLabel: "[Custo / Conversa] - Custo por Conversa Iniciada",
    pillLabel: "Custo por Conversa",
    tooltip: "Gastos divididos pelo total de conversas iniciadas.",
    align: "right",
    minWidth: 122,
  },
  {
    id: "sales",
    header: "VENDAS",
    modalLabel: "Vendas",
    pillLabel: "Vendas",
    tooltip: "Quantidade de pedidos principais aprovados atribuídos via UTM.",
    align: "right",
    minWidth: 88,
  },
  {
    id: "individualSales",
    header: "VENDAS IND.",
    modalLabel: "[Vendas Ind.] - Vendas Individuais",
    pillLabel: "Vendas Individuais",
    tooltip: "Total de itens vendidos (incluindo order bumps e upsells).",
    align: "right",
    minWidth: 112,
  },
  {
    id: "spend",
    header: "GASTOS",
    modalLabel: "Gastos",
    pillLabel: "Gastos",
    tooltip: "Investimento total reportado pela Meta no período.",
    align: "right",
    minWidth: 112,
  },
  {
    id: "revenue",
    header: "FATURAMENTO",
    modalLabel: "Faturamento",
    pillLabel: "Faturamento",
    tooltip: "Receita líquida aprovada atribuída via UTM no período.",
    align: "right",
    minWidth: 132,
  },
  {
    id: "profit",
    header: "LUCRO",
    modalLabel: "Lucro",
    pillLabel: "Lucro",
    tooltip: "Faturamento líquido menos gastos e custos de produto.",
    align: "right",
    minWidth: 118,
  },
  {
    id: "roas",
    header: "ROAS",
    modalLabel: "ROAS",
    pillLabel: "ROAS",
    tooltip: "Retorno sobre o gasto em anúncios (Faturamento ÷ Gastos).",
    align: "right",
    minWidth: 92,
  },
  {
    id: "margin",
    header: "MARGEM",
    modalLabel: "Margem",
    pillLabel: "Margem",
    tooltip: "Margem de lucro sobre o faturamento (Lucro ÷ Faturamento).",
    align: "right",
    minWidth: 102,
  },
  {
    id: "roi",
    header: "ROI",
    modalLabel: "ROI",
    pillLabel: "ROI",
    tooltip: "Retorno sobre o investimento total (Faturamento ÷ Custos).",
    align: "right",
    minWidth: 88,
  },
  {
    id: "ic",
    header: "IC",
    modalLabel: "IC",
    pillLabel: "IC",
    tooltip: "Inícios de checkout reportados pela Meta.",
    align: "right",
    minWidth: 74,
  },
  {
    id: "cpi",
    header: "CPI",
    modalLabel: "CPI",
    pillLabel: "CPI",
    tooltip: "Custo por início de checkout (Gastos ÷ IC).",
    align: "right",
    minWidth: 98,
  },
  {
    id: "cpc",
    header: "CPC",
    modalLabel: "CPC",
    pillLabel: "CPC",
    tooltip: "Custo por clique no link (Gastos ÷ Cliques).",
    align: "right",
    minWidth: 98,
  },
  {
    id: "ctr",
    header: "CTR",
    modalLabel: "CTR",
    pillLabel: "CTR",
    tooltip: "Taxa de cliques no link (Cliques ÷ Impressões).",
    align: "right",
    minWidth: 92,
  },
  {
    id: "cpm",
    header: "CPM",
    modalLabel: "CPM",
    pillLabel: "CPM",
    tooltip: "Custo por mil impressões.",
    align: "right",
    minWidth: 104,
  },
  {
    id: "impressions",
    header: "IMPRESSÕES",
    modalLabel: "Impressões",
    pillLabel: "Impressões",
    tooltip: "Número de vezes que os anúncios foram exibidos.",
    align: "right",
    minWidth: 112,
  },
  {
    id: "linkClicks",
    header: "CLIQUES",
    modalLabel: "Cliques",
    pillLabel: "Cliques",
    tooltip: "Cliques no link reportados pela Meta.",
    align: "right",
    minWidth: 96,
  },
  {
    id: "pageViews",
    header: "VIS. PÁGINA",
    modalLabel: "Visualizações de Página",
    pillLabel: "Visualizações de Página",
    tooltip: "Visualizações da página de destino (LPV).",
    align: "right",
    minWidth: 116,
  },
  {
    id: "costPerPageView",
    header: "CUSTO P/ VIS.",
    modalLabel: "Custo por Vis. de Página",
    pillLabel: "Custo por Vis. de Página",
    tooltip: "Custo por visualização da página de destino.",
    align: "right",
    minWidth: 118,
  },
  {
    id: "reach",
    header: "ALCANCE",
    modalLabel: "Alcance",
    pillLabel: "Alcance",
    tooltip: "Número de pessoas únicas alcançadas.",
    align: "right",
    minWidth: 98,
  },
  {
    id: "frequency",
    header: "FREQUÊNCIA",
    modalLabel: "Frequência",
    pillLabel: "Frequência",
    tooltip: "Média de impressões por pessoa alcançada.",
    align: "right",
    minWidth: 108,
  },
  {
    id: "bidCap",
    header: "BID CAP",
    modalLabel: "Bid Cap",
    pillLabel: "Bid Cap",
    tooltip: "Limite de lance configurado no conjunto de anúncios.",
    align: "right",
    minWidth: 102,
  },
  {
    id: "minSpend",
    header: "GASTO MÍN.",
    modalLabel: "Gasto Mín.",
    pillLabel: "Gasto Mín.",
    tooltip: "Meta mínima de gasto diário do conjunto.",
    align: "right",
    minWidth: 112,
  },
  {
    id: "maxSpend",
    header: "GASTO MÁX.",
    modalLabel: "Gasto Máx.",
    pillLabel: "Gasto Máx.",
    tooltip: "Limite máximo de gasto da campanha/conjunto.",
    align: "right",
    minWidth: 116,
  },
];

export const META_COLUMNS_MAP = new Map<MetaColumnId, MetaColumnDef>(
  META_COLUMNS.map((c) => [c.id, c]),
);

const VALID_COLUMN_IDS = new Set<string>(META_COLUMNS.map((c) => c.id));

export const META_COLUMNS_STORAGE_KEY = "rrbfy:meta-columns-v2";
export const META_ADVANCED_STORAGE_KEY = "rrbfy:meta-advanced-v2";
export const META_BANNER_DISMISSED_KEY = "rrbfy:meta-frontend-banner-dismissed";

export function parseStoredMetaColumns(
  raw: string | null,
  level: MetaLevel,
): MetaColumnId[] {
  if (!raw) return DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[level];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[level];
    const valid = parsed.filter(
      (id): id is MetaColumnId =>
        typeof id === "string" && VALID_COLUMN_IDS.has(id),
    );
    return valid.length > 0 ? valid : DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[level];
  } catch {
    return DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[level];
  }
}

export function parseStoredMetaAdvanced(
  raw: string | null,
): MetaAdvancedSettings {
  if (!raw) return DEFAULT_META_ADVANCED_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<MetaAdvancedSettings>;
    const validStatus =
      parsed.defaultStatus === "active" ||
      parsed.defaultStatus === "paused" ||
      parsed.defaultStatus === "with_issues"
        ? parsed.defaultStatus
        : "all";
    return {
      ignoreUnselected: Boolean(parsed.ignoreUnselected),
      defaultStatus: validStatus,
    };
  } catch {
    return DEFAULT_META_ADVANCED_SETTINGS;
  }
}

export function getMetaEntityLabels(level: MetaLevel): {
  singular: string;
  plural: string;
  filterNameLabel: string;
  filterStatusLabel: string;
  headerLabel: string;
} {
  switch (level) {
    case "accounts":
      return {
        singular: "CONTA",
        plural: "CONTAS",
        filterNameLabel: "Nome da Conta",
        filterStatusLabel: "Status da Conta",
        headerLabel: "CONTA",
      };
    case "adsets":
      return {
        singular: "CONJUNTO",
        plural: "CONJUNTOS",
        filterNameLabel: "Nome do Conjunto",
        filterStatusLabel: "Status do Conjunto",
        headerLabel: "CONJUNTO",
      };
    case "ads":
      return {
        singular: "ANÚNCIO",
        plural: "ANÚNCIOS",
        filterNameLabel: "Nome do Anúncio",
        filterStatusLabel: "Status do Anúncio",
        headerLabel: "ANÚNCIO",
      };
    default:
      return {
        singular: "CAMPANHA",
        plural: "CAMPANHAS",
        filterNameLabel: "Nome da Campanha",
        filterStatusLabel: "Status da Campanha",
        headerLabel: "CAMPANHA",
      };
  }
}
