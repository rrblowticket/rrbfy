import type {
  IntelligenceOfferConfig,
  MetricClassification,
  MetricThresholds,
} from "./calculations";

export type MetricDataSource = "meta" | "rrbfy" | "hybrid";
export type MetricUnit = "currency" | "percent" | "multiplier" | "integer" | "decimal";
export type FunnelStage = "atracao" | "pagina" | "checkout" | "conversao" | "financeiro" | "video";
export type MetaEntityLevel = "campaigns" | "adsets" | "ads";

export type IntelligenceMetricDef = {
  id: string;
  acronym: string;
  name: string;
  description: string;
  formula: string;
  source: MetricDataSource;
  sourceNote: string;
  unit: MetricUnit;
  funnelStage: FunnelStage;
  levels: MetaEntityLevel[];
  classificationRule: string;
  minDataRequirement: string;
};

/**
 * Catálogo centralizado de métricas da RRBfy Intelligence (Etapa 01).
 * Diferencia explicitamente métricas fornecidas pela Meta (como LPV) das
 * métricas confirmadas/registradas pela RRBfy (vendas, ticket, visitas reais).
 */
export const METRIC_CATALOG: IntelligenceMetricDef[] = [
  {
    id: "cpm",
    acronym: "CPM",
    name: "Custo por Mil Impressões",
    description: "Quanto a Meta cobra a cada 1.000 exibições do anúncio.",
    formula: "(Gasto ÷ Impressões) × 1.000",
    source: "meta",
    sourceNote: "Fornecido pela API de Insights da Meta.",
    unit: "currency",
    funnelStage: "atracao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável < R$ 25 · Atenção R$ 25–50 · Crítico > R$ 50",
    minDataRequirement: "Mínimo de 1.000 impressões recomendadas.",
  },
  {
    id: "ctr_link",
    acronym: "CTR (link)",
    name: "Taxa de Cliques no Link",
    description: "Percentual de impressões que geraram clique no link de destino.",
    formula: "(Cliques no link ÷ Impressões) × 100",
    source: "meta",
    sourceNote: "Fornecido pela API de Insights da Meta.",
    unit: "percent",
    funnelStage: "atracao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Avaliado em conjunto com CPC de link e Connect Rate.",
    minDataRequirement: "Mínimo de 1.000 impressões.",
  },
  {
    id: "cpc_link",
    acronym: "CPC (link)",
    name: "Custo por Clique no Link",
    description: "Custo médio por clique direcionado à página de vendas.",
    formula: "Gasto ÷ Cliques no link",
    source: "meta",
    sourceNote: "Fornecido pela API de Insights da Meta.",
    unit: "currency",
    funnelStage: "atracao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Quanto menor melhor, desde que mantenha conversão saudável.",
    minDataRequirement: "Mínimo de 30–50 cliques no link.",
  },
  {
    id: "reach",
    acronym: "Alcance",
    name: "Alcance",
    description: "Quantidade de pessoas únicas que visualizaram o anúncio no período.",
    formula: "Contagem deduplicada retornada pela Meta",
    source: "meta",
    sourceNote: "Fornecido pela Meta (não somável entre dias/níveis).",
    unit: "integer",
    funnelStage: "atracao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Referência de volume e saturação.",
    minDataRequirement: "Sem mínimo fixo.",
  },
  {
    id: "frequency",
    acronym: "Freq.",
    name: "Frequência",
    description: "Média de vezes que cada pessoa viu o anúncio no período.",
    formula: "Impressões ÷ Alcance",
    source: "meta",
    sourceNote: "Fornecido pela API de Insights da Meta.",
    unit: "decimal",
    funnelStage: "atracao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Acompanhe aumento de frequência junto com queda de CTR.",
    minDataRequirement: "Mínimo de 1.000 pessoas alcançadas.",
  },
  {
    id: "cpv",
    acronym: "CPV",
    name: "Custo por Visualização de Página",
    description: "Quanto custa levar uma visualização real da página de destino.",
    formula: "Gasto ÷ Visualizações de página",
    source: "meta",
    sourceNote:
      "Baseado em LPV da Meta. Não misture com visitas reais registradas pelo script RRBfy sem indicar a origem.",
    unit: "currency",
    funnelStage: "pagina",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável < 5% do ticket · Atenção 5–8% · Crítico > 8%",
    minDataRequirement: "Mínimo de 30–50 cliques no link.",
  },
  {
    id: "connect_rate",
    acronym: "Connect",
    name: "Connect Rate",
    description: "Percentual de cliques no link que efetivamente carregaram a página.",
    formula: "(Visualizações de página ÷ Cliques no link) × 100",
    source: "meta",
    sourceNote:
      "Calculado com LPV e cliques no link da Meta; valide contra visitas RRBfy para diagnosticar lentidão ou perda de pixel.",
    unit: "percent",
    funnelStage: "pagina",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável > 90% · Atenção 80–90% · Crítico < 80%",
    minDataRequirement: "Mínimo de 50 cliques no link.",
  },
  {
    id: "ic",
    acronym: "IC",
    name: "Inícios de Checkout",
    description: "Quantidade de visitantes que clicaram para ir ao checkout.",
    formula: "Contagem de eventos InitiateCheckout",
    source: "hybrid",
    sourceNote: "Pode vir da Meta (atribuído) ou do coletor RRBfy; identifique sempre a origem.",
    unit: "integer",
    funnelStage: "checkout",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Avaliado em conjunto com CPI e taxa de IC.",
    minDataRequirement: "Mínimo de 50 visualizações de página.",
  },
  {
    id: "cpi",
    acronym: "CPI",
    name: "Custo por Início de Checkout",
    description: "Custo médio para gerar uma tentativa de checkout.",
    formula: "Gasto ÷ Inícios de Checkout",
    source: "hybrid",
    sourceNote: "Gasto da Meta dividido por IC (identifique a fonte do IC).",
    unit: "currency",
    funnelStage: "checkout",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Referência inicial: até 25% do ticket médio.",
    minDataRequirement: "Mínimo de 10 inícios de checkout.",
  },
  {
    id: "ic_rate",
    acronym: "Pág→IC",
    name: "Taxa de Página para Checkout",
    description: "Percentual de visitantes da página que avançaram para o checkout.",
    formula: "(Inícios de Checkout ÷ Visualizações de página) × 100",
    source: "hybrid",
    sourceNote: "Comparar sempre usando a mesma origem para numerador e denominador.",
    unit: "percent",
    funnelStage: "checkout",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável > 20% · Atenção 8–20% · Crítico < 8%",
    minDataRequirement: "Mínimo de 50 visualizações de página.",
  },
  {
    id: "cpa",
    acronym: "CPA",
    name: "Custo por Aquisição",
    description: "Quanto custou em anúncios para gerar cada pedido principal aprovado.",
    formula: "Gasto ÷ Compras aprovadas (nulo se 0 compras)",
    source: "hybrid",
    sourceNote: "Gasto da Meta ÷ vendas confirmadas pela RRBfy via webhook de checkout.",
    unit: "currency",
    funnelStage: "conversao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Ideal até 35% do ticket (ou CPA máx. financeiro, o que for menor) · Aceitável 50% · Atenção 65%",
    minDataRequirement: "Mínimo de 5 compras aprovadas (nunca exibir R$ 0,00 sem vendas).",
  },
  {
    id: "checkout_conversion",
    acronym: "IC→Compra",
    name: "Conversão do Checkout",
    description: "Percentual de pessoas que iniciaram checkout e concluíram a compra.",
    formula: "(Compras aprovadas ÷ Inícios de Checkout) × 100",
    source: "hybrid",
    sourceNote: "Vendas confirmadas RRBfy ÷ inícios de checkout registrados.",
    unit: "percent",
    funnelStage: "conversao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável > 35% · Atenção 10–35% · Crítico < 10%",
    minDataRequirement: "Mínimo de 10 inícios de checkout.",
  },
  {
    id: "page_conversion",
    acronym: "Pág→Compra",
    name: "Conversão da Página para Compra",
    description: "Percentual de visualizações da página que se tornaram vendas aprovadas.",
    formula: "(Compras aprovadas ÷ Visualizações de página) × 100",
    source: "hybrid",
    sourceNote: "Vendas confirmadas RRBfy ÷ visualizações de página (diferencie LPV Meta de visita RRBfy).",
    unit: "percent",
    funnelStage: "conversao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável > 10% · Atenção 3–10% · Crítico < 3%",
    minDataRequirement: "Mínimo de 50 visualizações de página.",
  },
  {
    id: "order_bump_conversion",
    acronym: "OB%",
    name: "Conversão de Order Bump",
    description: "Percentual de pedidos aprovados que incluíram ao menos um order bump.",
    formula: "(Itens adicionais de bump ÷ Pedidos principais aprovados) × 100",
    source: "rrbfy",
    sourceNote: "Confirmado pela RRBfy agrupando itens pelo identificador raiz do checkout.",
    unit: "percent",
    funnelStage: "financeiro",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Saudável > 20% · Atenção 10–20% · Crítico < 10%",
    minDataRequirement: "Mínimo de 5 pedidos principais aprovados.",
  },
  {
    id: "avg_ticket",
    acronym: "Ticket",
    name: "Ticket Médio por Pedido",
    description: "Valor médio faturado por pedido principal aprovado, incluindo order bumps.",
    formula: "Receita bruta aprovada ÷ Pedidos principais aprovados",
    source: "rrbfy",
    sourceNote: "Confirmado pela RRBfy via webhooks de checkout.",
    unit: "currency",
    funnelStage: "financeiro",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Base principal para cálculo da linha de base Low Ticket.",
    minDataRequirement: "Mínimo de 5 pedidos principais aprovados.",
  },
  {
    id: "roas",
    acronym: "ROAS",
    name: "Retorno sobre Gasto em Anúncios",
    description: "Quantos reais voltam de faturamento para cada R$ 1,00 investido.",
    formula: "Faturamento aprovado ÷ Gasto em anúncios",
    source: "hybrid",
    sourceNote: "Receita confirmada RRBfy ÷ gasto reportado pela Meta.",
    unit: "multiplier",
    funnelStage: "financeiro",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule:
      "Saudável > 1,8x · Atenção 1,4x–1,8x · Crítico < 1,2x · Entre 1,2x e < 1,4x: faixa não definida (configurável)",
    minDataRequirement: "Mínimo de 5 vendas ou gasto acima do limite mínimo de teste.",
  },
  {
    id: "roi",
    acronym: "ROI",
    name: "Retorno sobre Investimento",
    description: "Percentual de lucro líquido obtido em relação ao investimento total.",
    formula: "(Lucro líquido ÷ Gasto total) × 100",
    source: "rrbfy",
    sourceNote: "Calculado pela RRBfy considerando receita líquida, gastos e custos.",
    unit: "percent",
    funnelStage: "financeiro",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Positivo indica lucro após mídia e custos configurados.",
    minDataRequirement: "Mínimo de 5 vendas aprovadas.",
  },
  {
    id: "margin",
    acronym: "Margem",
    name: "Margem de Lucro Líquida",
    description: "Percentual do faturamento que sobra como lucro após anúncios e custos.",
    formula: "(Lucro líquido ÷ Faturamento) × 100",
    source: "rrbfy",
    sourceNote: "Calculado pela RRBfy a partir dos custos configurados na oferta.",
    unit: "percent",
    funnelStage: "financeiro",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Compare com a margem desejada configurada na oferta.",
    minDataRequirement: "Mínimo de 5 vendas aprovadas.",
  },
  {
    id: "approval_rate",
    acronym: "Aprov.",
    name: "Taxa de Aprovação de Pagamentos",
    description: "Percentual de pedidos gerados que tiveram pagamento aprovado (ex.: Pix pago).",
    formula: "(Pedidos aprovados ÷ Pedidos totais iniciados) × 100",
    source: "rrbfy",
    sourceNote: "Calculado pela RRBfy com base nos status recebidos da plataforma de vendas.",
    unit: "percent",
    funnelStage: "conversao",
    levels: ["campaigns", "adsets", "ads"],
    classificationRule: "Quedas indicam fricção no pagamento, Pix não pago ou recusas de cartão.",
    minDataRequirement: "Mínimo de 10 pedidos gerados.",
  },
  {
    id: "hook_rate_3s",
    acronym: "Hook 3s",
    name: "Retenção nos 3 Primeiros Segundos",
    description: "Percentual de impressões em vídeo que assistiram ao menos 3 segundos.",
    formula: "(Visualizações de vídeo 3s ÷ Impressões) × 100",
    source: "meta",
    sourceNote: "Disponível apenas para criativos em vídeo via Insights da Meta.",
    unit: "percent",
    funnelStage: "video",
    levels: ["ads"],
    classificationRule: "Mede a força de retenção inicial (gancho) do criativo.",
    minDataRequirement: "Mínimo de 500 impressões em vídeo.",
  },
  {
    id: "hold_rate_thruplay",
    acronym: "Hold",
    name: "Retenção de Vídeo (ThruPlay)",
    description: "Percentual de pessoas que retiveram o vídeo até ThruPlay (15s ou fim).",
    formula: "(ThruPlays ÷ Visualizações de 3s) × 100",
    source: "meta",
    sourceNote: "Disponível apenas para criativos em vídeo via Insights da Meta.",
    unit: "percent",
    funnelStage: "video",
    levels: ["ads"],
    classificationRule: "Mede a capacidade do vídeo de manter a atenção após o gancho.",
    minDataRequirement: "Mínimo de 100 visualizações de 3 segundos.",
  },
];

export const METRIC_CATALOG_MAP = new Map<string, IntelligenceMetricDef>(
  METRIC_CATALOG.map((m) => [m.id, m]),
);

export function getMetricDefinition(id: string): IntelligenceMetricDef | null {
  return METRIC_CATALOG_MAP.get(id) ?? null;
}

/**
 * Classifica uma métrica usando os limiares da oferta.
 * Valores nulos, infinitos ou NaN sempre retornam "undefined".
 */
export function classifyMetricValue(
  metricId: string,
  value: number | null | undefined,
  config: Pick<IntelligenceOfferConfig, "thresholds" | "estimatedAvgTicket" | "mainPrice">,
  ticketOverride?: number,
): MetricClassification {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "undefined";
  }
  const t: MetricThresholds = config.thresholds;
  const ticket =
    ticketOverride && ticketOverride > 0
      ? ticketOverride
      : config.estimatedAvgTicket > 0
        ? config.estimatedAvgTicket
        : config.mainPrice;

  switch (metricId) {
    case "cpm":
      if (value < t.cpmHealthyMax) return "healthy";
      if (value <= t.cpmAttentionMax) return "attention";
      return "critical";

    case "cpv": {
      if (ticket <= 0) return "undefined";
      const pctOfTicket = (value / ticket) * 100;
      if (pctOfTicket < t.cpvHealthyMaxPercent) return "healthy";
      if (pctOfTicket <= t.cpvAttentionMaxPercent) return "attention";
      return "critical";
    }

    case "connect_rate":
      if (value > t.connectRateHealthyMin) return "healthy";
      if (value >= t.connectRateAttentionMin) return "attention";
      return "critical";

    case "ic_rate":
      if (value > t.pageToCheckoutHealthyMin) return "healthy";
      if (value >= t.pageToCheckoutAttentionMin) return "attention";
      return "critical";

    case "page_conversion":
      if (value > t.pageToPurchaseHealthyMin) return "healthy";
      if (value >= t.pageToPurchaseAttentionMin) return "attention";
      return "critical";

    case "checkout_conversion":
      if (value > t.checkoutConvHealthyMin) return "healthy";
      if (value >= t.checkoutConvAttentionMin) return "attention";
      return "critical";

    case "order_bump_conversion":
      if (value > t.orderBumpConvHealthyMin) return "healthy";
      if (value >= t.orderBumpConvAttentionMin) return "attention";
      return "critical";

    case "roas":
      if (value > t.roasHealthyMin) return "healthy";
      if (value >= t.roasAttentionMin) return "attention";
      if (value < t.roasCriticalMax) return "critical";
      // Faixa intermediária (padrão: >= 1,2x e < 1,4x) configurável pelo usuário
      return t.roasGapClassification ?? "undefined";

    default:
      return "undefined";
  }
}
