"use client";

import { useState } from "react";
import { HelpCircle, X } from "lucide-react";

export type HelpMetricKey =
  | "cpm"
  | "ctr_link"
  | "ctr_outbound"
  | "hook_rate"
  | "hold_rate"
  | "connect_rate"
  | "lpv_to_ic"
  | "ic_to_purchase"
  | "cpa_breakeven"
  | "cpa_target"
  | "roas"
  | "contribution_margin"
  | "wilson_95"
  | "attribution_views"
  | "rules_af";

export type HelpDefinition = {
  key: HelpMetricKey;
  term: string;
  formula: string;
  meaning: string;
  healthyRange: string;
  dropCause: string;
};

export const HELP_DICTIONARY: Record<HelpMetricKey, HelpDefinition> = {
  cpm: {
    key: "cpm",
    term: "CPM (Custo por Mil Impressões)",
    formula: "(Gasto / Impressões) × 1.000",
    meaning:
      "Quanto o leilão do Meta Ads cobra para exibir seu anúncio 1.000 vezes. Quanto maior, mais caro fica cada clique.",
    healthyRange: "Consulte a faixa da oferta. Padrão da Inteligência: saudável abaixo de R$ 25; crítico acima de R$ 50.",
    dropCause:
      "Público saturado, baixa qualidade/relevância do criativo ou concorrência alta no segmento.",
  },
  ctr_link: {
    key: "ctr_link",
    term: "CTR no Link",
    formula: "(Cliques no Link / Impressões) × 100",
    meaning:
      "Percentual de impressões que geram um clique em links do anúncio (incluindo links internos ou de destino).",
    healthyRange: ">= 1,2% para criativos frios de resposta direta.",
    dropCause:
      "Headline pouco atrativa, dor genérica no criativo ou oferta sem curiosidade específica.",
  },
  ctr_outbound: {
    key: "ctr_outbound",
    term: "CTR de Saída (Outbound CTR)",
    formula: "(Cliques de Saída / Impressões) × 100",
    meaning:
      "Mede apenas cliques que realmente saem do Instagram/Facebook em direção à sua página externa (mais fiel que Cliques Totais ou Cliques no Link).",
    healthyRange: ">= 0,9% em campanhas de vendas/tráfego externo.",
    dropCause:
      "Usuários clicando em 'Ver mais' ou no perfil sem intenção real de abrir o link externo.",
  },
  hook_rate: {
    key: "hook_rate",
    term: "Hook Rate (Retenção de 3s)",
    formula: "(Visualizações de 3 segundos / Impressões) × 100",
    meaning:
      "Exclusivo para vídeos: mostra quantos % das pessoas param de rolar o feed nos primeiros 3 segundos. Para imagens/carrossel, é N/A.",
    healthyRange: ">= 25% (ótimo acima de 32%).",
    dropCause:
      "Abertura lenta, visual sem contraste ou frase inicial sem impacto na dor da persona.",
  },
  hold_rate: {
    key: "hold_rate",
    term: "Hold Rate (Retenção até ThruPlay)",
    formula: "(ThruPlays / Visualizações de 3 segundos) × 100",
    meaning:
      "Dos que pararam nos primeiros 3 segundos, quantos assistiram até 15s ou o fim (em vídeos menores de 15s, ThruPlay equivale à visualização completa).",
    healthyRange: ">= 15% a 25%.",
    dropCause:
      "O corpo do vídeo não sustenta a promessa da abertura ou demora para demonstrar valor prático.",
  },
  connect_rate: {
    key: "connect_rate",
    term: "Connect Rate (Taxa de Conexão na Página)",
    formula: "(Visualizações da Página de Destino LPV / Cliques de Saída) × 100",
    meaning:
      "Percentual de pessoas que clicaram para sair do anúncio e esperaram a página carregar até o evento PageView/LPV disparar.",
    healthyRange: "Consulte a faixa da oferta. Padrão da Inteligência: saudável acima de 90%; crítico abaixo de 80%.",
    dropCause:
      "Página pesada no 4G mobile, imagens gigantes (> 200 KB), excesso de redirecionamentos ou script no rodapé.",
  },
  lpv_to_ic: {
    key: "lpv_to_ic",
    term: "Taxa Página → Checkout (LPV → IC)",
    formula: "(Initiate Checkout / LPV) × 100",
    meaning:
      "Quantos visitantes que abriram sua página clicaram no botão de compra para ir ao checkout.",
    healthyRange: "Consulte a faixa da oferta. Padrão da Inteligência: saudável acima de 20%; crítico abaixo de 8%.",
    dropCause:
      "Desalinhamento entre o anúncio e a promessa da primeira dobra, falta de clareza de preço/planos ou CTA pouco visível.",
  },
  ic_to_purchase: {
    key: "ic_to_purchase",
    term: "Taxa Checkout → Compra Aprovada (IC → Venda)",
    formula: "(Checkouts Aprovados / Initiate Checkout) × 100",
    meaning:
      "Quantas aberturas de checkout viram vendas pagas. Pix pendentes ficam separados e NÃO entram aqui como aprovação.",
    healthyRange: "Consulte a faixa da oferta. Padrão da Inteligência: saudável acima de 35%; crítico abaixo de 10%.",
    dropCause:
      "Muitos Pix gerados sem pagamento, recusa de cartão, surpresa de preço/taxas no checkout ou falta de prova social/garantia.",
  },
  cpa_breakeven: {
    key: "cpa_breakeven",
    term: "CPA Break-Even (Ponto de Empate)",
    formula: "(L − C) / F",
    meaning:
      "Valor máximo que você pode pagar em mídia (considerando F se houver câmbio/IOF/imposto na mídia) por venda sem ter prejuízo. L é sua receita líquida após taxas da Hotmart; C são custos variáveis adicionais.",
    healthyRange: "Seu CPA real deve ficar abaixo do CPA Break-Even.",
    dropCause:
      "Se o CPA real passar desse limite, cada nova venda gera prejuízo líquido.",
  },
  cpa_target: {
    key: "cpa_target",
    term: "CPA Alvo (Com Margem Desejada)",
    formula: "[L × (1 − m) − C] / F",
    meaning:
      "CPA máximo para atingir sua margem líquida planejada (m). Quando m + C superam 100% de L, o modelo é sinalizado como inviável.",
    healthyRange: "CPA Real <= CPA Alvo (Regra A).",
    dropCause:
      "CPA entre Alvo e Break-Even ainda dá lucro pequeno, mas abaixo da meta financeira.",
  },
  roas: {
    key: "roas",
    term: "ROAS Líquido Realizado",
    formula: "Receita Líquida Realizada / Investimento em Mídia",
    meaning:
      "Retorno líquido na Hotmart para cada R$ 1,00 gasto em anúncios no Meta (usando checkouts únicos aprovados, sem Pix pendente ou reembolso).",
    healthyRange: ">= ROAS Alvo (calculado por L / CPA Alvo (receita líquida)).",
    dropCause:
      "Queda de Connect Rate, baixa conversão em vendas ou excesso de verba concentrada em anúncios sem retorno.",
  },
  contribution_margin: {
    key: "contribution_margin",
    term: "Resultado de Contribuição & Margem",
    formula: "Receita Líquida Total − (C × Checkouts) − (Mídia × F)",
    meaning:
      "Lucro real gerado pela campanha no período após custos variáveis configurados e custo efetivo de mídia. Com C=0 e F=1, exibe o aviso de Custo Parcial.",
    healthyRange: "Positivo e com margem >= m.",
    dropCause:
      "Anúncios acima do teto de teste sem pausar ou gargalos no meio do funil.",
  },
  wilson_95: {
    key: "wilson_95",
    term: "Intervalo de Confiança Wilson 95%",
    formula: "Wilson score interval(sucessos, tentativas, z=1,96)",
    meaning:
      "Mostra a faixa real provável de conversão em amostras pequenas. Ex.: 1 venda em 10 cliques parece 10%, mas a faixa real vai de 1,8% a 40,4% — protege você de tirar conclusões apressadas.",
    healthyRange: "Faixa estreita conforme o volume de sessões/ICs cresce.",
    dropCause:
      "Amostras pequenas geram intervalos largos (Regra F de proteção estatística).",
  },
  attribution_views: {
    key: "attribution_views",
    term: "3 Visões Separadas de Atribuição",
    formula: "(A) UTM Exata vs (B) Fallback Comercial Total vs (C) Pixel Meta",
    meaning:
      "Nunca misturamos as fontes: (A) mostra só vendas rastreadas na entidade; (B) soma também vendas Hotmart sem UTM no mesmo dashboard; (C) mostra o que o Pixel da Meta atribuiu.",
    healthyRange: "Visão A próxima da Visão B (> 85% rastreado).",
    dropCause:
      "Botões sem UTM na página ou falhas na API/webhook geram diferença grande entre A e B.",
  },
  rules_af: {
    key: "rules_af",
    term: "Motor Consultivo Regras A–F",
    formula: "Regras determinísticas sem alterar sua conta Meta",
    meaning:
      "Regra A: Vencedor abaixo do CPA Alvo | Regra B: Atingiu teto de teste sem vendas (sugere pausa consultiva) | Regra C: Gargalo de criativo/CTR | Regra D: Página/Connect Rate/Oferta | Regra E: Checkout/Pagamento | Regra F: Proteção contra amostra pequena ou falha Hotmart/UTM.",
    healthyRange: "Decisões transparentes baseadas em dados reais.",
    dropCause:
      "Nenhuma regra executa alterações no Meta Ads; você mantém 100% do controle.",
  },
};

export function MetricHelpButton({
  metricKey,
  label,
}: {
  metricKey: HelpMetricKey;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const info = HELP_DICTIONARY[metricKey];
  if (!info) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
        title={`O que significa ${info.term}?`}
      >
        <HelpCircle className="size-3.5 text-primary" />
        {label ?? "O que significa?"}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="card w-full max-w-lg animate-pop-in overflow-hidden p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <h3 className="text-sm font-semibold text-fg">{info.term}</h3>
                <code className="mt-1 inline-block rounded bg-elevated px-2 py-0.5 font-mono text-[11px] text-primary">
                  {info.formula}
                </code>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid size-7 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5 text-xs leading-relaxed">
              <p className="text-fg">{info.meaning}</p>
              <div className="rounded-lg border border-positive/25 bg-positive/5 p-2.5">
                <span className="font-semibold text-positive">Referência saudável: </span>
                <span className="text-fg/90">{info.healthyRange}</span>
              </div>
              <div className="rounded-lg border border-chart-amber/25 bg-chart-amber/5 p-2.5">
                <span className="font-semibold text-chart-amber">Quando cai ou piora: </span>
                <span className="text-fg/90">{info.dropCause}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

