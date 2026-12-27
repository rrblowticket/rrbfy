export const WEBHOOK_TEST_MESSAGE = "Teste de configuração do webhook recebido com sucesso (ignorado nas métricas de vendas).";

export type DeliveryEvidence = {
  pixel_id: string;
  channel: string;
  delivery_status: string;
  http_status: number | null;
  events_received: number | null;
  created_at: string;
};

export function acceptedDelivery(row: Pick<DeliveryEvidence, "channel" | "delivery_status" | "http_status" | "events_received">) {
  return row.channel === "server" && row.delivery_status === "accepted" &&
    row.http_status !== null && row.http_status >= 200 && row.http_status < 300 &&
    (row.events_received ?? 0) > 0;
}

export function summarizeDelivery(ids: string[], evidence: DeliveryEvidence[], credentialsUpdatedAt?: string | null) {
  const targets = [...new Set(ids)];
  const cutoff = credentialsUpdatedAt ? Date.parse(credentialsUpdatedAt) : NaN;
  const rows = Number.isFinite(cutoff)
    ? evidence.filter(e => Date.parse(e.created_at) >= cutoff && e.channel === "server")
    : [];
  const states = targets.map(id => {
    const latest = rows.filter(e => e.pixel_id === id && (acceptedDelivery(e) || e.delivery_status === "rejected"))
      .sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    return { id, status: latest ? acceptedDelivery(latest) ? "accepted" : "rejected" : "pending", at: latest?.created_at ?? null };
  });
  const accepted = states.filter(s => s.status === "accepted").length;
  const rejected = states.filter(s => s.status === "rejected").length;
  const status = accepted && accepted === targets.length ? "accepted" : accepted ? "partial" : rejected ? "rejected" : "pending";
  return { status, accepted, total: targets.length, lastAcceptedAt: states.filter(s => s.status === "accepted").map(s => s.at).sort().at(-1) ?? null };
}
