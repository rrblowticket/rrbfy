"use client";

import { Fragment, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Film,
  GitCompare,
  Image as ImageIcon,
  PauseCircle,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { classifyOperationalStatus } from "@/lib/meta/ad-status";
import type { DiagnosticEntityNode, RuleCode } from "@/lib/diagnostico/types";
import {
  cn,
  formatCurrency,
  formatInteger,
  formatPercent,
  formatRoas,
} from "@/lib/utils";

const RULE_BADGE: Record<
  RuleCode,
  { label: string; tone: "positive" | "warning" | "negative" | "primary" | "lilac" | "neutral" }
> = {
  A: { label: "Monitoramento / OK", tone: "positive" },
  B: { label: "Teto sem venda", tone: "negative" },
  C: { label: "Criativo / CTR", tone: "warning" },
  D: { label: "Página / Oferta", tone: "warning" },
  E: { label: "Checkout / CPA", tone: "negative" },
  F: { label: "Amostra / Tracking", tone: "lilac" },
};

function FormatIcon({ format }: { format: DiagnosticEntityNode["creativeFormat"] }) {
  if (format === "video") return <Film className="size-3.5 text-primary" />;
  if (format === "image" || format === "carousel") {
    return <ImageIcon className="size-3.5 text-chart-amber" />;
  }
  return null;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (s.includes(";") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function DiagnosticoHierarchy({
  hierarchy,
  showAdvanced,
}: {
  hierarchy: DiagnosticEntityNode[];
  showAdvanced: boolean;
}) {
  const [search, setSearch] = useState("");
  const [ruleFilter, setRuleFilter] = useState<string>("all");
  const [onlyRecommendPause, setOnlyRecommendPause] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const c of hierarchy.slice(0, 3)) {
      initial[c.id] = true;
    }
    return initial;
  });
  const [compareAds, setCompareAds] = useState<DiagnosticEntityNode[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [pauseModalNode, setPauseModalNode] = useState<DiagnosticEntityNode | null>(null);
  const [detailNode, setDetailNode] = useState<DiagnosticEntityNode | null>(null);

  const q = search.trim().toLowerCase();

  function matchesNode(node: DiagnosticEntityNode): boolean {
    const textMatch =
      !q ||
      node.name.toLowerCase().includes(q) ||
      node.campaignName.toLowerCase().includes(q) ||
      (node.adsetName ?? "").toLowerCase().includes(q);
    const ruleMatch = ruleFilter === "all" || node.ruleTriggered === ruleFilter;
    const pauseMatch = !onlyRecommendPause || node.recommendPause;
    if (textMatch && ruleMatch && pauseMatch) return true;
    return node.children.some((child) => matchesNode(child));
  }

  const visibleCampaigns = hierarchy.filter(matchesNode);

  function toggleExpand(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleCompare(ad: DiagnosticEntityNode) {
    setCompareAds((prev) => {
      if (prev.some((p) => p.id === ad.id)) {
        return prev.filter((p) => p.id !== ad.id);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), ad];
      }
      return [...prev, ad];
    });
  }

  function exportSanitizedCsv() {
    const headers = [
      "Nivel",
      "Campanha",
      "Conjunto",
      "Anuncio",
      "Status",
      "Formato",
      "Gasto",
      "Impressoes",
      "Cliques_Link",
      "Cliques_Saida",
      "CTR_Link_%",
      "Connect_Rate_%",
      "Hook_Rate_%",
      "LPV",
      "IC",
      "Vendas_UTM_Exata",
      "Receita_Liquida_UTM",
      "CPA_Exato",
      "ROAS_Exato",
      "Regra",
      "Recomenda_Pausa",
    ];

    const rows: string[] = [headers.join(";")];
    function pushNode(n: DiagnosticEntityNode) {
      rows.push(
        [
          n.level,
          n.campaignName,
          n.adsetName ?? "",
          n.adName ?? "",
          n.effectiveStatus,
          n.creativeFormat,
          n.metrics.spend.toFixed(2),
          n.metrics.impressions,
          n.metrics.linkClicks,
          n.metrics.outboundClicks ?? "",
          n.metrics.ctrLink ?? "",
          n.metrics.connectRate ?? "",
          n.metrics.hookRate ?? "",
          n.metrics.lpv,
          n.metrics.ic,
          n.metrics.exactCheckoutsApproved,
          n.metrics.exactNetRevenue.toFixed(2),
          n.metrics.exactCpa ?? "",
          n.metrics.exactRoas ?? "",
          n.ruleTriggered,
          n.recommendPause ? "SIM" : "NAO",
        ]
          .map(escapeCsvCell)
          .join(";"),
      );
      for (const ch of n.children) pushNode(ch);
    }

    for (const c of visibleCampaigns) pushNode(c);

    const blob = new Blob([`\uFEFF${rows.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `diagnostico-rrbfy-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function renderRow(node: DiagnosticEntityNode, depth: number) {
    const isExp = Boolean(expanded[node.id]);
    const hasChildren = node.children.length > 0;
    const rule = RULE_BADGE[node.ruleTriggered];
    const isSelectedCompare = compareAds.some((a) => a.id === node.id);

    return (
      <Fragment key={`${node.level}-${node.id}`}>
        <tr
          className={cn(
            "border-b border-line/60 transition-colors hover:bg-elevated/35",
            depth === 0 && "bg-elevated/15 font-medium",
            node.recommendPause && "bg-negative/[0.04]",
          )}
        >
          {/* Hierarquia / Nome */}
          <td className="py-2.5 pr-3 pl-3">
            <div
              className="flex items-center gap-1.5"
              style={{ paddingLeft: `${depth * 18}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(node.id)}
                  className="grid size-5 shrink-0 place-items-center rounded text-muted hover:bg-elevated hover:text-fg"
                  aria-label={isExp ? "Recolher" : "Expandir"}
                >
                  {isExp ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
              ) : (
                <span className="inline-block w-5 shrink-0 text-center text-[10px] text-muted">
                  •
                </span>
              )}

              {node.level === "ad" && (
                <input
                  type="checkbox"
                  checked={isSelectedCompare}
                  onChange={() => toggleCompare(node)}
                  title="Selecionar para comparar (até 3 anúncios)"
                  className="size-3.5 rounded border-line accent-primary"
                />
              )}

              <FormatIcon format={node.creativeFormat} />

              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setDetailNode(node)}
                  className="truncate text-left text-xs font-medium text-fg hover:text-primary"
                  title={node.name}
                >
                  {node.name}
                </button>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                  <span className="uppercase">
                    {node.level === "campaign"
                      ? "Campanha"
                      : node.level === "adset"
                        ? "Conjunto"
                        : "Anúncio"}
                  </span>
                  {node.budget > 0 && (
                    <span>
                      · {node.budgetType ?? "Orç."}: {formatCurrency(node.budget)}
                    </span>
                  )}
                  {(() => {
                    const op = classifyOperationalStatus(node.effectiveStatus);
                    if (op.isActive) return null;
                    return (
                      <span className={op.isArchived ? "text-muted" : "text-chart-amber"}>
                        · {op.labelPtBr}
                      </span>
                    );
                  })()}
                </div>
              </div>
            </div>
          </td>

          {/* Gasto */}
          <td className="metric px-2 py-2.5 text-xs text-fg">
            {formatCurrency(node.metrics.spend)}
          </td>

          {/* CTR */}
          <td className="metric px-2 py-2.5 text-xs text-fg">
            {node.metrics.ctrOutbound !== null
              ? `${node.metrics.ctrOutbound}%`
              : node.metrics.ctrLink !== null
                ? `${node.metrics.ctrLink}%`
                : "—"}
          </td>

          {/* Hook Rate */}
          {showAdvanced && (
            <td className="metric px-2 py-2.5 text-xs text-muted">
              {node.creativeFormat === "video"
                ? node.metrics.hookRate !== null
                  ? `${node.metrics.hookRate}%`
                  : "—"
                : "N/A"}
            </td>
          )}

          {/* Connect Rate */}
          <td className="metric px-2 py-2.5 text-xs text-fg">
            {node.metrics.connectRate !== null
              ? `${node.metrics.connectRate}%`
              : "—"}
          </td>

          {/* LPV / IC */}
          <td className="metric px-2 py-2.5 text-xs text-muted">
            {formatInteger(node.metrics.lpv)} / {formatInteger(node.metrics.ic)}
          </td>

          {/* Vendas UTM Exata */}
          <td className="metric px-2 py-2.5 text-xs font-semibold text-fg">
            {node.metrics.exactCheckoutsApproved}
            {node.metrics.exactPendingPixCount > 0 && (
              <span className="ml-1 text-[10px] font-normal text-chart-amber">
                (+{node.metrics.exactPendingPixCount} Pix)
              </span>
            )}
          </td>

          {/* CPA & ROAS */}
          <td className="metric px-2 py-2.5 text-xs">
            <div className="text-fg">
              {node.metrics.exactCpa !== null ? formatCurrency(node.metrics.exactCpa) : "—"}
            </div>
            <div className="text-[10px] text-muted">
              {node.metrics.exactRoas !== null ? formatRoas(node.metrics.exactRoas) : "—"}
            </div>
          </td>

          {/* Diagnóstico & Ação Consultiva */}
          <td className="px-3 py-2.5 text-right">
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Badge tone={rule.tone}>{rule.label}</Badge>
              {node.recommendPause && (
                <button
                  type="button"
                  onClick={() => setPauseModalNode(node)}
                  className="inline-flex items-center gap-1 rounded-md border border-negative/40 bg-negative/10 px-2 py-0.5 text-[11px] font-medium text-negative hover:bg-negative/20"
                >
                  <PauseCircle className="size-3" /> Recomendar pausa
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailNode(node)}
                className="grid size-6 place-items-center rounded text-muted hover:bg-elevated hover:text-fg"
                title="Abrir ficha detalhada"
              >
                <Eye className="size-3.5" />
              </button>
            </div>
          </td>
        </tr>

        {isExp &&
          node.children.filter(matchesNode).map((child) => renderRow(child, depth + 1))}
      </Fragment>
    );
  }

  return (
    <>
      <Card>
        <CardHeader
          title="Árvore Campanha → Conjunto → Anúncio"
          description="Clique na seta para expandir, marque até 3 anúncios para comparar ou abra a recomendação consultiva"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {compareAds.length >= 2 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setCompareModalOpen(true)}
                >
                  <GitCompare /> Comparar ({compareAds.length})
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={exportSanitizedCsv}>
                <Download /> Exportar CSV
              </Button>
            </div>
          }
        />

        {/* Filtros locais da árvore */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-5 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-3.5 text-muted" />
            <input
              className="input h-8 pl-8 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar campanha, conjunto ou anúncio…"
            />
          </div>

          <select
            className="input h-8 w-auto text-xs"
            value={ruleFilter}
            onChange={(e) => setRuleFilter(e.target.value)}
          >
            <option value="all">Todas as regras (A–F)</option>
            <option value="A">Regra A · Escala/OK</option>
            <option value="B">Regra B · Teto sem vendas</option>
            <option value="C">Regra C · Criativo/CTR</option>
            <option value="D">Regra D · Página/Oferta</option>
            <option value="E">Regra E · Checkout/CPA</option>
            <option value="F">Regra F · Amostra/Tracking</option>
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated/40 px-2.5 py-1.5 text-xs text-fg">
            <input
              type="checkbox"
              checked={onlyRecommendPause}
              onChange={(e) => setOnlyRecommendPause(e.target.checked)}
              className="accent-negative"
            />
            Só recomendação de pausa
          </label>
        </div>

        <div className="overflow-x-auto">
          {visibleCampaigns.length === 0 ? (
            <p className="py-12 text-center text-xs text-muted">
              Nenhuma campanha ou anúncio encontrado para os filtros aplicados.
            </p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-elevated/30 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  <th className="py-2.5 pr-3 pl-3">Entidade</th>
                  <th className="px-2 py-2.5">Gasto</th>
                  <th className="px-2 py-2.5">CTR</th>
                  {showAdvanced && <th className="px-2 py-2.5">Hook 3s</th>}
                  <th className="px-2 py-2.5">Connect</th>
                  <th className="px-2 py-2.5">LPV / IC</th>
                  <th className="px-2 py-2.5">Vendas UTM</th>
                  <th className="px-2 py-2.5">CPA / ROAS</th>
                  <th className="px-3 py-2.5 text-right">Diagnóstico</th>
                </tr>
              </thead>
              <tbody>{visibleCampaigns.map((c) => renderRow(c, 0))}</tbody>
            </table>
          )}
        </div>
      </Card>

      {/* Modal Recomendar Pausa (Estreitamente Consultivo) */}
      {pauseModalNode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setPauseModalNode(null)}
        >
          <div
            className="card w-full max-w-lg animate-pop-in overflow-hidden p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div className="flex items-center gap-2 text-negative">
                <ShieldAlert className="size-4" />
                <h3 className="text-sm font-semibold text-fg">
                  Recomendação Consultiva de Pausa
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPauseModalNode(null)}
                className="grid size-7 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-3 space-y-3 text-xs leading-relaxed">
              <div className="rounded-lg border border-primary/30 bg-primary/10 p-3 text-fg">
                <strong>Modo somente leitura garantido:</strong> o RRBFY nunca altera orçamentos nem pausa anúncios na sua conta do Meta Ads automaticamente.
              </div>
              <p className="font-semibold text-fg">{pauseModalNode.name}</p>
              <p className="text-negative">{pauseModalNode.pauseReason}</p>
              {pauseModalNode.priorityFinding && (
                <ul className="list-disc space-y-1 pl-4 text-muted">
                  {pauseModalNode.priorityFinding.whyItHappened.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                  {pauseModalNode.priorityFinding.actionPlan.map((a, idx) => (
                    <li key={`a-${idx}`} className="text-fg">
                      {a}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drawer Detalhe do Anúncio / Entidade */}
      {detailNode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          onClick={() => setDetailNode(null)}
        >
          <div
            className="h-full w-full max-w-md overflow-y-auto border-l border-line bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <Badge tone={RULE_BADGE[detailNode.ruleTriggered].tone}>
                  {RULE_BADGE[detailNode.ruleTriggered].label}
                </Badge>
                <h3 className="mt-1.5 text-sm font-semibold text-fg">{detailNode.name}</h3>
                <p className="text-[11px] text-muted">{detailNode.campaignName}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailNode(null)}
                className="grid size-7 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {detailNode.sampleWarning && (
                <div className="rounded-lg border border-chart-lilac/30 bg-chart-lilac/10 p-3 text-fg">
                  {detailNode.sampleWarning}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-line bg-elevated/40 p-2.5">
                  <span className="text-muted">Gasto / CPM</span>
                  <p className="metric mt-0.5 font-semibold text-fg">
                    {formatCurrency(detailNode.metrics.spend)} ·{" "}
                    {detailNode.metrics.cpm !== null
                      ? formatCurrency(detailNode.metrics.cpm)
                      : "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-elevated/40 p-2.5">
                  <span className="text-muted">Hook / Hold</span>
                  <p className="metric mt-0.5 font-semibold text-fg">
                    {detailNode.creativeFormat === "video"
                      ? `${detailNode.metrics.hookRate ?? "—"}% / ${detailNode.metrics.holdRate ?? "—"}%`
                      : "N/A (Imagem)"}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-elevated/40 p-2.5">
                  <span className="text-muted">Connect Rate</span>
                  <p className="metric mt-0.5 font-semibold text-fg">
                    {detailNode.metrics.connectRate !== null
                      ? `${detailNode.metrics.connectRate}%`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-elevated/40 p-2.5">
                  <span className="text-muted">LPV → IC / IC → Compra</span>
                  <p className="metric mt-0.5 font-semibold text-fg">
                    {detailNode.metrics.icFromLpvRate !== null
                      ? `${detailNode.metrics.icFromLpvRate}%`
                      : "—"}{" "}
                    /{" "}
                    {detailNode.metrics.exactIcToPurchaseRate !== null
                      ? `${detailNode.metrics.exactIcToPurchaseRate}%`
                      : "—"}
                  </p>
                </div>
              </div>

              {detailNode.priorityFinding && (
                <div className="space-y-2 rounded-xl border border-line bg-elevated/30 p-3.5">
                  <p className="font-semibold text-fg">{detailNode.priorityFinding.title}</p>
                  <p className="text-muted">{detailNode.priorityFinding.summary}</p>
                  <ul className="list-disc space-y-1 pl-4 text-fg/90">
                    {detailNode.priorityFinding.actionPlan.map((act, i) => (
                      <li key={i}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Comparar até 3 anúncios lado a lado */}
      {compareModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setCompareModalOpen(false)}
        >
          <div
            className="card w-full max-w-4xl animate-pop-in overflow-hidden p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-sm font-semibold text-fg">
                Comparação de Anúncios ({compareAds.length}/3)
              </h3>
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                className="grid size-7 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th className="py-2 pr-4">Métrica</th>
                    {compareAds.map((a) => (
                      <th key={a.id} className="px-3 py-2 font-semibold text-fg">
                        {a.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  <tr>
                    <td className="py-2 pr-4 text-muted">Formato</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="px-3 py-2 uppercase">
                        {a.creativeFormat}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 text-muted">Gasto</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="metric px-3 py-2">
                        {formatCurrency(a.metrics.spend)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 text-muted">Hook Rate / Hold Rate</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="metric px-3 py-2">
                        {a.creativeFormat === "video"
                          ? `${a.metrics.hookRate ?? "—"}% / ${a.metrics.holdRate ?? "—"}%`
                          : "N/A"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 text-muted">CTR Saída / Link</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="metric px-3 py-2">
                        {formatPercent(a.metrics.ctrOutbound ?? a.metrics.ctrLink ?? 0)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 text-muted">Connect Rate</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="metric px-3 py-2">
                        {a.metrics.connectRate !== null ? `${a.metrics.connectRate}%` : "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 text-muted">LPV → IC</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="metric px-3 py-2">
                        {a.metrics.icFromLpvRate !== null ? `${a.metrics.icFromLpvRate}%` : "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 text-muted">Vendas UTM / CPA / ROAS</td>
                    {compareAds.map((a) => (
                      <td key={a.id} className="metric px-3 py-2 font-semibold text-positive">
                        {a.metrics.exactCheckoutsApproved} ·{" "}
                        {a.metrics.exactCpa !== null ? formatCurrency(a.metrics.exactCpa) : "—"} ·{" "}
                        {a.metrics.exactRoas !== null ? formatRoas(a.metrics.exactRoas) : "—"}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
