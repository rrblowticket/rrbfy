import type { Metadata } from "next";
import { Megaphone, ShoppingCart, Webhook } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PLATFORMS } from "@/lib/platforms";

export const metadata: Metadata = {
  title: "Integrações",
  description: "Conecte plataformas de anúncios, checkouts e gateways de pagamento.",
};

const CHECKOUTS = [
  "Hotmart",
  "Kiwify",
  "Eduzz",
  "Monetizze",
  "Braip",
  "Perfect Pay",
  "Yampi",
  "Shopify",
  "Cartpanda",
  "Appmax",
  "Pagar.me",
  "Mercado Pago",
];

function IntegrationCard({
  name,
  description,
  initials,
  color,
  connected,
}: {
  name: string;
  description: string;
  initials: string;
  color: string;
  connected: boolean;
}) {
  return (
    <div className="card flex flex-col p-4 transition-colors hover:border-[#36414f]">
      <div className="flex items-start justify-between gap-3">
        <span
          className="grid size-10 place-items-center rounded-lg text-sm font-bold"
          style={{ background: `${color}1f`, color }}
        >
          {initials}
        </span>
        <Badge tone={connected ? "positive" : "neutral"}>{connected ? "Conectado" : "Não conectado"}</Badge>
      </div>
      <h3 className="mt-3 text-sm font-semibold text-fg">{name}</h3>
      <p className="mt-0.5 flex-1 text-xs text-muted">{description}</p>
      <Button variant={connected ? "secondary" : "primary"} size="sm" className="mt-4 w-full" disabled>
        {connected ? "Gerenciar" : "Conectar"}
      </Button>
    </div>
  );
}

function Section({ icon: Icon, title, description, children }: { icon: typeof Megaphone; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-8 place-items-center rounded-lg border border-line bg-elevated">
          <Icon className="size-4 text-primary" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          <p className="text-xs text-muted">{description}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{children}</div>
    </section>
  );
}

export default function IntegracoesPage() {
  return (
    <>
      <PageHeader
        title="Integrações"
        description="Conecte quantas contas de anúncio e plataformas de venda quiser — sem limites."
        actions={<Badge tone="warning">Conexões via API habilitadas na Etapa 2</Badge>}
      />

      <Section icon={Megaphone} title="Plataformas de anúncios" description="Importa gastos, campanhas, conjuntos e anúncios.">
        {Object.values(PLATFORMS).map((p) => (
          <IntegrationCard
            key={p.id}
            name={`${p.name} Ads`}
            description={`Contas de anúncio, campanhas e métricas do ${p.name}.`}
            initials={p.name.slice(0, 2)}
            color={p.color}
            connected={p.connectorReady}
          />
        ))}
      </Section>

      <Section icon={ShoppingCart} title="Checkouts e gateways" description="Recebe vendas via webhook e atribui pelas UTMs.">
        {CHECKOUTS.map((name) => (
          <IntegrationCard
            key={name}
            name={name}
            description="Vendas aprovadas, pendentes, reembolsos e chargebacks."
            initials={name.slice(0, 2)}
            color="#10B981"
            connected={false}
          />
        ))}
      </Section>

      <Section icon={Webhook} title="Personalizado" description="Envie eventos de qualquer sistema.">
        <IntegrationCard name="Webhook genérico" description="Endpoint HTTP para enviar pedidos em JSON." initials="{}" color="#9896DC" connected={false} />
        <IntegrationCard name="API rrbfy" description="Acesso programático aos seus dados." initials="API" color="#F59E0B" connected={false} />
      </Section>
    </>
  );
}
