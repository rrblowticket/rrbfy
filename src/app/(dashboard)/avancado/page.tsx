import type { Metadata } from "next";
import { KeyRound, RefreshCw, Shield, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Avançado",
  description: "Janela de atribuição, sincronização e chaves de API.",
};

export default function AvancadoPage() {
  return (
    <>
      <PageHeader title="Avançado" description="Configurações de atribuição, sincronização e acesso via API." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Modelo de atribuição" />
          <div className="space-y-4 p-5">
            <div>
              <label htmlFor="attr-model" className="label">Janela e modelo</label>
              <select id="attr-model" className="input" defaultValue="last_click_7d">
                <option value="last_click_7d">Último clique — 7 dias</option>
                <option value="last_click_1d">Último clique — 1 dia</option>
                <option value="first_click_7d">Primeiro clique — 7 dias</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border border-line bg-elevated/40 p-3.5">
              <div className="flex items-center gap-3">
                <SlidersHorizontal className="size-4 text-primary" />
                <div>
                  <p className="text-sm font-medium text-fg">Incluir vendas pendentes no ROAS</p>
                  <p className="text-xs text-muted">Pix e boleto aguardando pagamento</p>
                </div>
              </div>
              <Switch id="include-pending" label="Incluir vendas pendentes no ROAS" />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Sincronização e API" />
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-line bg-elevated/40 p-3.5">
              <div className="flex items-center gap-3">
                <RefreshCw className="size-4 text-positive" />
                <div>
                  <p className="text-sm font-medium text-fg">Sincronização automática</p>
                  <p className="text-xs text-muted">Atualiza métricas a cada 5 minutos</p>
                </div>
              </div>
              <Switch id="auto-sync" label="Sincronização automática" defaultChecked />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-app p-3.5">
              <div className="flex items-center gap-3">
                <KeyRound className="size-4 text-chart-lilac" />
                <div>
                  <p className="text-sm font-medium text-fg">Chaves de API</p>
                  <p className="text-xs text-muted">Disponível após conectar o banco na Etapa 2</p>
                </div>
              </div>
              <Button variant="secondary" size="sm" disabled>Gerar chave</Button>
            </div>
            <p className="flex items-center gap-2 text-xs text-muted">
              <Shield className="size-3.5" /> Tokens de plataformas são armazenados apenas no servidor.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
