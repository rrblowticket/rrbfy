import type { Metadata } from "next";
import { Suspense } from "react";
import { ShoppingCart } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, Badge } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { extractTestShortId } from "@/lib/tracking/sck";
import { repairHotmartOrdersForUser } from "@/lib/webhooks/normalize";
import { formatCurrency } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pedidos",
  description: "Todos os pedidos recebidos com status e atribuição de campanha.",
};

type OrderStatus = "approved" | "pending" | "refunded" | "chargeback" | "refused";
type OrderRow = {
  id: string;
  date: string;
  externalId: string;
  platform: string;
  product: string;
  payment: string;
  status: OrderStatus;
  utmSource: string;
  campaign: string;
  amount: number;
};

const STATUS: Record<
  OrderStatus,
  { label: string; tone: "positive" | "warning" | "negative" | "lilac" | "neutral" }
> = {
  approved: { label: "Aprovado", tone: "positive" },
  pending: { label: "Pendente", tone: "warning" },
  refunded: { label: "Reembolsado", tone: "lilac" },
  chargeback: { label: "Chargeback", tone: "negative" },
  refused: { label: "Recusado", tone: "neutral" },
};

const PAYMENT_LABEL: Record<string, string> = {
  pix: "Pix",
  credit_card: "Cartão",
  debit_card: "Débito",
  boleto: "Boleto",
  other: "Outro",
};

const columns: Column<OrderRow>[] = [
  { key: "date", header: "Data" },
  {
    key: "externalId",
    header: "Pedido",
    render: (r) => <span className="metric font-mono text-xs">{r.externalId}</span>,
  },
  {
    key: "platform",
    header: "Plataforma",
    render: (r) => <span className="uppercase text-xs text-muted">{r.platform}</span>,
  },
  { key: "product", header: "Produto" },
  { key: "payment", header: "Pagamento" },
  {
    key: "status",
    header: "Status",
    render: (r) => (
      <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>
        {STATUS[r.status]?.label ?? r.status}
      </Badge>
    ),
  },
  { key: "utmSource", header: "Origem" },
  { key: "campaign", header: "Campanha" },
  {
    key: "amount",
    header: "Valor Líq.",
    numeric: true,
    render: (r) => formatCurrency(r.amount),
  },
];

type RawPedido = {
  id: string;
  external_order_id: string;
  platform: string;
  product_name: string;
  status: string;
  payment_method: string;
  gross_amount: number;
  net_amount: number;
  utm_source: string | null;
  utm_campaign: string | null;
  utm_term?: string | null;
  sck?: string | null;
  xcod?: string | null;
  created_at: string;
  dashboard_id?: string | null;
};

async function PedidosList() {
  let rows: OrderRow[] = [];
  if (isSupabaseConfigured) {
    const supabase = await createClient();
    const { activeDashboardId, isDefaultDashboard } =
      await resolveActiveDashboard(supabase);

    const fetchOrders = (withDashboardCol: boolean) =>
      supabase
        .from("sales_orders")
        .select(
          withDashboardCol
            ? "id,external_order_id,platform,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_term,sck,xcod,created_at,dashboard_id"
            : "id,external_order_id,platform,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_term,sck,xcod,created_at",
        )
        .order("created_at", { ascending: false })
        .limit(120);

    const [initialRes, webhooksRes, testsRes] = await Promise.all([
      fetchOrders(true),
      supabase.from("webhooks_config").select("platform,dashboard_id"),
      supabase
        .from("tracking_tests")
        .select("id,details")
        .order("created_at", { ascending: false })
        .limit(60),
    ]);

    let ordersRes = initialRes;
    let hasDashCol = true;
    if (ordersRes.error && ordersRes.error.message.includes("dashboard_id")) {
      hasDashCol = false;
      ordersRes = await fetchOrders(false);
    }

    let rawOrders = (ordersRes.data ?? []) as unknown as RawPedido[];

    const hasSuspectHotmartOrder = rawOrders.some(
      (o) =>
        o.platform === "hotmart" &&
        Number(o.gross_amount ?? 0) > 0 &&
        Number(o.net_amount ?? 0) > 0 &&
        Number(o.net_amount ?? 0) <= Number(o.gross_amount ?? 0) * 0.45,
    );
    if (hasSuspectHotmartOrder) {
      const fixed = await repairHotmartOrdersForUser(supabase);
      if (fixed > 0) {
        const refreshed = await fetchOrders(hasDashCol);
        if (refreshed.data) {
          rawOrders = refreshed.data as unknown as RawPedido[];
        }
      }
    }

    const webhookRows = (webhooksRes.data ?? []) as {
      platform: string;
      dashboard_id?: string | null;
    }[];
    const hasAnyDashboardWebhooks = webhookRows.some((w) => Boolean(w.dashboard_id));
    const platformsOnActive = new Set(
      webhookRows
        .filter(
          (w) =>
            w.dashboard_id === activeDashboardId ||
            (isDefaultDashboard && !w.dashboard_id),
        )
        .map((w) => w.platform),
    );
    const platformsOnOthers = new Set(
      webhookRows
        .filter((w) => w.dashboard_id && w.dashboard_id !== activeDashboardId)
        .map((w) => w.platform),
    );

    const testDashboardByShortId = new Map<string, string>();
    for (const t of testsRes.data ?? []) {
      const det = (t.details ?? {}) as Record<string, unknown>;
      if (typeof det.dashboard_id === "string" && det.dashboard_id) {
        testDashboardByShortId.set(String(t.id).slice(0, 8).toLowerCase(), det.dashboard_id);
      }
    }

    const filtered = rawOrders.filter((o) => {
      if (!activeDashboardId) return true;
      if (o.dashboard_id) {
        return o.dashboard_id === activeDashboardId;
      }
      const shortId = extractTestShortId(o.utm_term, o.sck, o.xcod);
      if (shortId && testDashboardByShortId.has(shortId)) {
        return testDashboardByShortId.get(shortId) === activeDashboardId;
      }
      if (hasAnyDashboardWebhooks) {
        if (!platformsOnActive.has(o.platform) && platformsOnOthers.has(o.platform)) {
          return false;
        }
      }
      return true;
    });

    rows = filtered.map((o) => ({
      id: o.id,
      date: new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(o.created_at)),
      externalId: o.external_order_id,
      platform: o.platform,
      product: o.product_name,
      payment: PAYMENT_LABEL[o.payment_method] ?? o.payment_method,
      status: o.status as OrderStatus,
      utmSource: o.utm_source ?? "—",
      campaign: o.utm_campaign ?? "—",
      amount: Number(o.net_amount ?? 0),
    }));
  }

  return (
    <Card className="overflow-hidden">
      <DataTable
        columns={columns}
        rows={rows}
        minWidth={1050}
        empty={
          <EmptyState
            icon={ShoppingCart}
            title="Nenhum pedido recebido"
            description="Conecte um webhook em Integrações para começar a receber pedidos em tempo real."
          />
        }
      />
    </Card>
  );
}

export default function PedidosPage() {
  return (
    <>
      <PageHeader
        title="Pedidos"
        description="Pedidos recebidos dos seus checkouts (Hotmart, Kiwify, Cakto, Kirvano, Mercado Pago), já atribuídos às UTMs."
      />
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl border border-line bg-surface" />}>
        <PedidosList />
      </Suspense>
    </>
  );
}
