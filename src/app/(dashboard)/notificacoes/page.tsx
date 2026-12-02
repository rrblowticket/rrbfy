import type { Metadata } from "next";
import { Bell, Mail, MessageSquare, Smartphone } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

export const metadata: Metadata = {
  title: "Notificações",
  description: "Configure alertas de vendas, regras executadas e limites de gasto.",
};

const CHANNELS = [
  { id: "ch-app", icon: Bell, title: "No aplicativo", description: "Alertas no painel rrbfy", enabled: true },
  { id: "ch-email", icon: Mail, title: "E-mail", description: "Resumo diário e alertas críticos", enabled: true },
  { id: "ch-whatsapp", icon: MessageSquare, title: "WhatsApp", description: "Notificações instantâneas de vendas", enabled: false },
  { id: "ch-push", icon: Smartphone, title: "Push / Telegram", description: "Alertas em tempo real no celular", enabled: false },
];

const EVENTS = [
  { id: "ev-sale", title: "Venda aprovada", description: "Dispara a cada novo pedido aprovado." },
  { id: "ev-rule", title: "Regra executada", description: "Quando uma regra pausar, ativar ou escalar." },
  { id: "ev-roas", title: "Queda de ROAS", description: "Quando uma campanha ficar abaixo do ROAS mínimo." },
  { id: "ev-sync", title: "Falha de sincronização", description: "Se um token expirar ou uma conta perder acesso." },
];

export default function NotificacoesPage() {
  return (
    <>
      <PageHeader title="Notificações" description="Escolha onde e quando deseja ser avisado sobre suas campanhas e vendas." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Canais" description="Onde você recebe os alertas." />
          <ul className="divide-y divide-line">
            {CHANNELS.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-lg border border-line bg-elevated">
                    <c.icon className="size-4 text-primary" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-fg">{c.title}</p>
                    <p className="text-xs text-muted">{c.description}</p>
                  </div>
                </div>
                <Switch id={c.id} label={c.title} defaultChecked={c.enabled} />
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Eventos" description="Quais acontecimentos geram notificação." />
          <ul className="divide-y divide-line">
            {EVENTS.map((e, i) => (
              <li key={e.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-sm font-medium text-fg">{e.title}</p>
                  <p className="text-xs text-muted">{e.description}</p>
                </div>
                <Switch id={e.id} label={e.title} defaultChecked={i < 2} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
