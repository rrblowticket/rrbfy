import type { Metadata } from "next";
import { Banknote, CreditCard, Landmark, QrCode, Save } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Taxas",
  description: "Configure impostos e taxas de gateway para calcular o lucro real.",
};

function PercentInput({ id, label, defaultValue, suffix = "%" }: { id: string; label: string; defaultValue: string; suffix?: string }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="relative">
        <input id={id} inputMode="decimal" defaultValue={defaultValue} className="input metric pr-10" />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">{suffix}</span>
      </div>
    </div>
  );
}

const METHODS = [
  { id: "pix", label: "Pix", icon: QrCode, pct: "0,99", fixed: "0,00" },
  { id: "card", label: "Cartão de crédito", icon: CreditCard, pct: "4,99", fixed: "0,49" },
  { id: "boleto", label: "Boleto", icon: Banknote, pct: "0,00", fixed: "3,49" },
];

export default function TaxasPage() {
  return (
    <>
      <PageHeader
        title="Taxas"
        description="Essas taxas são descontadas do faturamento para chegar ao faturamento líquido e ao lucro."
        actions={<Button disabled><Save /> Salvar alterações</Button>}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Impostos" description="Aplicados sobre o faturamento bruto." />
          <div className="space-y-4 p-5">
            <PercentInput id="tax-rate" label="Alíquota de imposto" defaultValue="6,00" />
            <div>
              <label htmlFor="tax-regime" className="label">Regime tributário</label>
              <select id="tax-regime" className="input" defaultValue="simples">
                <option value="simples">Simples Nacional</option>
                <option value="presumido">Lucro Presumido</option>
                <option value="real">Lucro Real</option>
                <option value="mei">MEI</option>
              </select>
            </div>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Taxas por método de pagamento" description="Percentual + valor fixo por transação aprovada." />
          <div className="divide-y divide-line">
            {METHODS.map((m) => (
              <div key={m.id} className="grid items-end gap-4 p-5 sm:grid-cols-[1fr_160px_160px]">
                <div className="flex items-center gap-3 self-center">
                  <span className="grid size-9 place-items-center rounded-lg border border-line bg-elevated">
                    <m.icon className="size-4 text-primary" />
                  </span>
                  <span className="text-sm font-medium text-fg">{m.label}</span>
                </div>
                <PercentInput id={`${m.id}-pct`} label="Percentual" defaultValue={m.pct} />
                <PercentInput id={`${m.id}-fixed`} label="Fixo por venda" defaultValue={m.fixed} suffix="R$" />
              </div>
            ))}
          </div>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader title="Outras deduções" />
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <PercentInput id="antecipation" label="Taxa de antecipação" defaultValue="0,00" />
            <PercentInput id="chargeback-reserve" label="Reserva para chargeback" defaultValue="0,00" />
            <PercentInput id="affiliate" label="Comissão de afiliados (média)" defaultValue="0,00" />
            <div className="flex items-end">
              <p className="flex items-center gap-2 text-xs text-muted">
                <Landmark className="size-4" /> Taxas por produto poderão ser definidas na Etapa 2.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
