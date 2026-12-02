import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  AlertTriangle,
  BadgeDollarSign,
  CircleDollarSign,
  Clock3,
  Coins,
  Landmark,
  Megaphone,
  PackageMinus,
  Percent,
  Plug,
  Receipt,
  ShieldAlert,
  Target,
  TrendingUp,
  Undo2,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClasses } from "@/components/ui/button";
import { ResumoFilterBar } from "@/components/resumo/resumo-filters";
import { KpiCard, ProductSalesCard } from "@/components/resumo/kpi-card";
import { ResumoCharts } from "@/components/resumo/resumo-charts";
import { getResumoData, resolveResumoFilters } from "@/lib/data/resumo";
import {
  formatCurrency,
  formatInteger,
  formatPercent,
  formatRoas,
} from "@/lib/utils";

export const metadata: Metadata = {
  title: "Resumo",
  description:
    "Visão geral de faturamento líquido, gastos com anúncios, lucro, ROAS e funil de vendas.",
};

async function ResumoContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParamsPromise;
  const filters = resolveResumoFilters(rawParams);
  const data = await getResumoData(filters);
  const { kpis } = data;

  const profitTone = kpis.profit < 0 ? "negative" : "positive";
  const roasTone = kpis.spend > 0 && kpis.roas < 1 ? "negative" : "positive";
  const roiTone = kpis.roi < 0 ? "negative" : "positive";
  const marginTone = kpis.margin < 0 ? "negative" : "positive";

  return (
    <>
      <ResumoFilterBar filters={filters} options={data.filterOptions} />

      {!data.hasAnyData && (
        <div className="mb-6 flex flex-col items-start justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium text-fg">
              Nenhum dado registrado para os filtros selecionados
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Conecte uma conta Meta Ads ou configure um webhook de checkout para acompanhar suas métricas em tempo real.
            </p>
          </div>
          <Link
            href="/integracoes"
            className={buttonClasses({ variant: "primary", size: "sm" })}
          >
            <Plug /> Configurar integrações
          </Link>
        </div>
      )}

      {/* Grid de KPIs — 5 linhas com tooltips explicativos */}
      <section aria-label="Indicadores de desempenho" className="space-y-3 sm:space-y-4">
        {/* Linha 1: Faturamento Líquido, Gastos com anúncios, ROAS, Lucro */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          <KpiCard
            label="Faturamento Líquido"
            value={formatCurrency(kpis.netRevenue)}
            subtext={`Bruto: ${formatCurrency(kpis.grossRevenue)} · ${formatInteger(kpis.approvedCount)} vendas`}
            tooltip="Soma do valor líquido (net_amount) das vendas aprovadas no período."
            icon={CircleDollarSign}
            tone="positive"
          />
          <KpiCard
            label="Gastos com anúncios"
            value={formatCurrency(kpis.spend)}
            tooltip="Investimento total registrado nas contas de anúncios no período selecionado."
            icon={Megaphone}
            tone="primary"
          />
          <KpiCard
            label="ROAS"
            value={formatRoas(kpis.roas)}
            tooltip="Retorno sobre o investimento em anúncios (Faturamento Líquido ÷ Gastos com anúncios)."
            icon={TrendingUp}
            tone={roasTone}
            colorValue={kpis.spend > 0}
          />
          <KpiCard
            label="Lucro"
            value={formatCurrency(kpis.profit)}
            tooltip="Faturamento Líquido − Gastos com anúncios − (taxas e despesas ativas configuradas)."
            icon={Wallet}
            tone={profitTone}
            colorValue={kpis.profit !== 0}
          />
        </div>

        {/* Linha 2: Vendas por Produto, Vendas Pendentes, ROI, Custos de Produto */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          <ProductSalesCard
            items={kpis.salesByProduct}
            tooltip="Ranking de produtos vendidos no período com quantidade aprovada e faturamento."
          />
          <KpiCard
            label="Vendas Pendentes"
            value={formatCurrency(kpis.pendingSales.amount)}
            subtext={`${formatInteger(kpis.pendingSales.count)} pedidos aguardando pagamento`}
            tooltip="Pedidos com status pendente (Pix ou boleto gerados e ainda não pagos)."
            icon={Clock3}
            tone="warning"
          />
          <KpiCard
            label="ROI"
            value={formatPercent(kpis.roi)}
            tooltip="Retorno sobre o investimento: (Lucro ÷ Gastos com anúncios) × 100."
            icon={BadgeDollarSign}
            tone={roiTone}
            colorValue={kpis.spend > 0}
          />
          <KpiCard
            label="Custos de Produto"
            value={formatCurrency(kpis.productCosts)}
            tooltip="Soma dos custos de produto ativos cadastrados em Taxas e Despesas."
            icon={PackageMinus}
            tone="default"
          />
        </div>

        {/* Linha 3: Vendas Reembolsadas, Margem (%), Despesas adicionais */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <KpiCard
            label="Vendas Reembolsadas"
            value={formatCurrency(kpis.refundedSales.amount)}
            subtext={`${formatInteger(kpis.refundedSales.count)} reembolsos`}
            tooltip="Valor total dos pedidos marcados como reembolsados no período."
            icon={Undo2}
            tone="negative"
          />
          <KpiCard
            label="Margem (%)"
            value={formatPercent(kpis.margin)}
            tooltip="Margem de lucro líquido: (Lucro ÷ Faturamento Líquido) × 100."
            icon={Percent}
            tone={marginTone}
            colorValue={kpis.netRevenue > 0}
          />
          <KpiCard
            label="Despesas adicionais"
            value={formatCurrency(kpis.additionalExpenses)}
            tooltip="Despesas extras ativas (ferramentas, equipe, criativos) abatidas do lucro."
            icon={Receipt}
            tone="default"
          />
        </div>

        {/* Linha 4: Imposto sobre vendas, Reembolso (%), Taxas */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <KpiCard
            label="Imposto sobre vendas"
            value={formatCurrency(kpis.salesTax)}
            tooltip="Imposto configurado sobre o faturamento das vendas aprovadas."
            icon={Landmark}
            tone="default"
          />
          <KpiCard
            label="Reembolso (%)"
            value={formatPercent(kpis.refundRate)}
            tooltip="Percentual de pedidos reembolsados em relação ao total de pedidos."
            icon={AlertTriangle}
            tone="warning"
          />
          <KpiCard
            label="Taxas"
            value={formatCurrency(kpis.gatewayFees)}
            tooltip="Taxas de gateway e processamento configuradas sobre as transações."
            icon={Coins}
            tone="default"
          />
        </div>

        {/* Linha 5: CPA, Imposto total, Chargeback (%), Imposto Meta Ads */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          <KpiCard
            label="CPA"
            value={formatCurrency(kpis.cpa)}
            tooltip="Custo por aquisição: Gastos com anúncios ÷ Vendas aprovadas."
            icon={Target}
            tone="lilac"
          />
          <KpiCard
            label="Imposto total"
            value={formatCurrency(kpis.totalTax)}
            tooltip="Soma do Imposto sobre vendas com o Imposto Meta Ads."
            icon={Landmark}
            tone="default"
          />
          <KpiCard
            label="Chargeback (%)"
            value={formatPercent(kpis.chargebackRate)}
            tooltip="Percentual de pedidos contestados (chargeback) sobre o total de pedidos."
            icon={ShieldAlert}
            tone="negative"
          />
          <KpiCard
            label="Imposto Meta Ads"
            value={formatCurrency(kpis.metaTax)}
            tooltip="Tributação configurada sobre o gasto em anúncios no Meta Ads."
            icon={Megaphone}
            tone="primary"
          />
        </div>
      </section>

      <ResumoCharts data={data} />
    </>
  );
}

function ResumoSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-28 rounded-xl border border-line bg-surface" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl border border-line bg-surface" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="h-72 rounded-xl border border-line bg-surface" />
        <div className="h-72 rounded-xl border border-line bg-surface" />
      </div>
    </div>
  );
}

export default function ResumoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <PageHeader
        title="Resumo"
        description="Acompanhe faturamento líquido, gastos, lucro real, funil de conversão e métricas por horário."
        actions={
          <Link href="/integracoes" className={buttonClasses({ variant: "secondary" })}>
            <Plug /> Conectar fontes
          </Link>
        }
      />
      <Suspense fallback={<ResumoSkeleton />}>
        <ResumoContent searchParamsPromise={searchParams} />
      </Suspense>
    </>
  );
}
