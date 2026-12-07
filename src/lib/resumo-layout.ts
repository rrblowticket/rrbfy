"use client";

import { useSyncExternalStore } from "react";

export type WidgetCategory =
  | "metas"
  | "geral"
  | "graficos"
  | "impostos"
  | "whatsapp"
  | "recorrencia";

export type ResumoWidgetId =
  // Metas
  | "goal_net_revenue"
  | "goal_profit"
  // Geral
  | "net_revenue"
  | "spend"
  | "roas"
  | "profit"
  | "pending_sales"
  | "roi"
  | "product_costs"
  | "refunded_sales"
  | "margin"
  | "additional_expenses"
  | "refund_rate"
  | "gateway_fees"
  | "cpa"
  | "chargeback_rate"
  // Gráficos Avançados
  | "sales_by_product"
  | "conversion_funnel"
  | "hourly_cumulative"
  | "hourly_profit"
  | "hourly_sales"
  | "payment_donut"
  | "sales_by_source"
  | "approval_rates"
  | "sales_by_weekday"
  // Impostos
  | "sales_tax"
  | "total_tax"
  | "meta_tax"
  // WhatsApp
  | "whatsapp_sales"
  // Recorrência
  | "recurring_sales";

export type GridItem = {
  id: ResumoWidgetId;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type WidgetMeta = {
  id: ResumoWidgetId;
  title: string;
  category: WidgetCategory;
  defaultW: number;
  defaultH: number;
  minW: number;
  minH: number;
  hasSettings?: boolean;
};

export type ResumoGoals = {
  goal_net_revenue: number;
  goal_profit: number;
};

export const WIDGET_CATEGORIES: {
  id: WidgetCategory;
  label: string;
  hasSettingsIcon?: boolean;
}[] = [
  { id: "metas", label: "Metas" },
  { id: "geral", label: "Geral" },
  { id: "graficos", label: "Gráficos Avançados" },
  { id: "impostos", label: "Impostos" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "recorrencia", label: "Métricas de recorrência", hasSettingsIcon: true },
];

export const RESUMO_WIDGETS: WidgetMeta[] = [
  // Metas
  {
    id: "goal_net_revenue",
    title: "Metas Diárias / Faturamento Líquido",
    category: "metas",
    defaultW: 4,
    defaultH: 2,
    minW: 3,
    minH: 2,
    hasSettings: true,
  },
  {
    id: "goal_profit",
    title: "Metas Diárias / Lucro",
    category: "metas",
    defaultW: 4,
    defaultH: 2,
    minW: 3,
    minH: 2,
    hasSettings: true,
  },
  // Geral
  {
    id: "net_revenue",
    title: "Faturamento Líquido",
    category: "geral",
    defaultW: 4,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "spend",
    title: "Gastos com anúncios",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "roas",
    title: "ROAS",
    category: "geral",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "profit",
    title: "Lucro",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "pending_sales",
    title: "Vendas Pendentes",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "roi",
    title: "ROI",
    category: "geral",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "product_costs",
    title: "Custos de Produto",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "refunded_sales",
    title: "Vendas Reembolsadas",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "margin",
    title: "Margem",
    category: "geral",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "additional_expenses",
    title: "Despesas adicionais",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "refund_rate",
    title: "Reembolso",
    category: "geral",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "gateway_fees",
    title: "Taxas",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "cpa",
    title: "CPA",
    category: "geral",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "chargeback_rate",
    title: "Chargeback",
    category: "geral",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  // Gráficos Avançados
  {
    id: "sales_by_product",
    title: "Vendas por Produto",
    category: "graficos",
    defaultW: 4,
    defaultH: 3,
    minW: 3,
    minH: 2,
  },
  {
    id: "conversion_funnel",
    title: "Funil de Conversão (Meta Ads)",
    category: "graficos",
    defaultW: 7,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "hourly_cumulative",
    title: "Faturamento x Investimento x Lucro por Hora",
    category: "graficos",
    defaultW: 5,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "hourly_profit",
    title: "Lucro por Horário",
    category: "graficos",
    defaultW: 6,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "hourly_sales",
    title: "Vendas por Horário",
    category: "graficos",
    defaultW: 6,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "payment_donut",
    title: "Vendas por Pagamento",
    category: "graficos",
    defaultW: 4,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "sales_by_source",
    title: "Vendas por Fonte",
    category: "graficos",
    defaultW: 4,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "approval_rates",
    title: "Taxa de Aprovação",
    category: "graficos",
    defaultW: 4,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  {
    id: "sales_by_weekday",
    title: "Vendas por Dia da Semana",
    category: "graficos",
    defaultW: 12,
    defaultH: 3,
    minW: 4,
    minH: 3,
  },
  // Impostos
  {
    id: "sales_tax",
    title: "Imposto sobre vendas",
    category: "impostos",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "total_tax",
    title: "Imposto total",
    category: "impostos",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  {
    id: "meta_tax",
    title: "Imposto Meta Ads",
    category: "impostos",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  // WhatsApp
  {
    id: "whatsapp_sales",
    title: "Vendas via WhatsApp",
    category: "whatsapp",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
  // Métricas de recorrência
  {
    id: "recurring_sales",
    title: "Recorrência / Assinaturas",
    category: "recorrencia",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    minH: 1,
  },
];

export const WIDGET_MAP = new Map<ResumoWidgetId, WidgetMeta>(
  RESUMO_WIDGETS.map((w) => [w.id, w]),
);

export const DEFAULT_RESUMO_LAYOUT: GridItem[] = [
  // Linha 0
  { id: "net_revenue", x: 0, y: 0, w: 4, h: 1 },
  { id: "spend", x: 4, y: 0, w: 3, h: 1 },
  { id: "roas", x: 7, y: 0, w: 2, h: 1 },
  { id: "profit", x: 9, y: 0, w: 3, h: 1 },
  // Linhas 1-3
  { id: "sales_by_product", x: 0, y: 1, w: 4, h: 3 },
  { id: "pending_sales", x: 4, y: 1, w: 3, h: 1 },
  { id: "roi", x: 7, y: 1, w: 2, h: 1 },
  { id: "product_costs", x: 9, y: 1, w: 3, h: 1 },
  { id: "refunded_sales", x: 4, y: 2, w: 3, h: 1 },
  { id: "margin", x: 7, y: 2, w: 2, h: 1 },
  { id: "additional_expenses", x: 9, y: 2, w: 3, h: 1 },
  { id: "sales_tax", x: 4, y: 3, w: 3, h: 1 },
  { id: "refund_rate", x: 7, y: 3, w: 2, h: 1 },
  { id: "gateway_fees", x: 9, y: 3, w: 3, h: 1 },
  // Linha 4
  { id: "cpa", x: 1, y: 4, w: 3, h: 1 },
  { id: "total_tax", x: 4, y: 4, w: 3, h: 1 },
  { id: "chargeback_rate", x: 7, y: 4, w: 2, h: 1 },
  { id: "meta_tax", x: 9, y: 4, w: 3, h: 1 },
  // Gráficos
  { id: "conversion_funnel", x: 0, y: 5, w: 7, h: 3 },
  { id: "hourly_cumulative", x: 7, y: 5, w: 5, h: 3 },
  { id: "hourly_profit", x: 0, y: 8, w: 6, h: 3 },
  { id: "hourly_sales", x: 6, y: 8, w: 6, h: 3 },
  { id: "payment_donut", x: 0, y: 11, w: 4, h: 3 },
  { id: "sales_by_source", x: 4, y: 11, w: 4, h: 3 },
  { id: "approval_rates", x: 8, y: 11, w: 4, h: 3 },
  { id: "sales_by_weekday", x: 0, y: 14, w: 12, h: 3 },
];

const DEFAULT_GOALS: ResumoGoals = {
  goal_net_revenue: 1000,
  goal_profit: 500,
};

function layoutKey(dashboardId: string) {
  return `rrbfy:resumo-layout:${dashboardId}`;
}

function goalsKey(dashboardId: string) {
  return `rrbfy:resumo-goals:${dashboardId}`;
}

function overlaps(a: GridItem, b: GridItem): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function clampItem(item: GridItem): GridItem {
  const meta = WIDGET_MAP.get(item.id);
  const minW = meta?.minW ?? 2;
  const minH = meta?.minH ?? 1;
  const w = Math.min(12, Math.max(minW, Math.round(item.w)));
  const h = Math.max(minH, Math.round(item.h));
  const x = Math.min(12 - w, Math.max(0, Math.round(item.x)));
  const y = Math.max(0, Math.round(item.y));
  return { ...item, x, y, w, h };
}

/**
 * Places or resizes `active` at its chosen coordinates and pushes overlapping
 * cards downwards without auto-compacting existing free spaces upwards.
 */
export function resolveGridCollisions(items: GridItem[], active: GridItem): GridItem[] {
  const cleanActive = clampItem(active);
  const rest = items
    .filter((i) => i.id !== cleanActive.id)
    .map((i) => ({ ...clampItem(i) }))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const placed: GridItem[] = [cleanActive];

  for (const item of rest) {
    let candidate = { ...item };
    let moved = true;
    let safety = 0;
    while (moved && safety < 200) {
      moved = false;
      safety += 1;
      for (const blocker of placed) {
        if (overlaps(candidate, blocker)) {
          candidate = { ...candidate, y: blocker.y + blocker.h };
          moved = true;
        }
      }
    }
    placed.push(candidate);
  }

  return placed;
}

function readSavedLayout(dashboardId: string): GridItem[] {
  if (typeof window === "undefined") return DEFAULT_RESUMO_LAYOUT;
  try {
    const raw = localStorage.getItem(layoutKey(dashboardId));
    if (!raw) return DEFAULT_RESUMO_LAYOUT;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_RESUMO_LAYOUT;
    const valid = parsed.filter(
      (item): item is GridItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as GridItem).id === "string" &&
        WIDGET_MAP.has((item as GridItem).id) &&
        typeof (item as GridItem).x === "number" &&
        typeof (item as GridItem).y === "number" &&
        typeof (item as GridItem).w === "number" &&
        typeof (item as GridItem).h === "number",
    );
    return valid.length > 0 ? valid.map(clampItem) : DEFAULT_RESUMO_LAYOUT;
  } catch {
    return DEFAULT_RESUMO_LAYOUT;
  }
}

function readSavedGoals(dashboardId: string): ResumoGoals {
  if (typeof window === "undefined") return DEFAULT_GOALS;
  try {
    const raw = localStorage.getItem(goalsKey(dashboardId));
    if (!raw) return DEFAULT_GOALS;
    const parsed = JSON.parse(raw) as Partial<ResumoGoals>;
    return {
      goal_net_revenue:
        typeof parsed.goal_net_revenue === "number" && parsed.goal_net_revenue > 0
          ? parsed.goal_net_revenue
          : DEFAULT_GOALS.goal_net_revenue,
      goal_profit:
        typeof parsed.goal_profit === "number" && parsed.goal_profit > 0
          ? parsed.goal_profit
          : DEFAULT_GOALS.goal_profit,
    };
  } catch {
    return DEFAULT_GOALS;
  }
}

export type EditorSnapshot = {
  isEditing: boolean;
  editingDashboardId: string | null;
  draftItems: GridItem[] | null;
  savedLayouts: Record<string, GridItem[]>;
  savedGoals: Record<string, ResumoGoals>;
};

const SERVER_EDITOR_SNAPSHOT: EditorSnapshot = {
  isEditing: false,
  editingDashboardId: null,
  draftItems: null,
  savedLayouts: {},
  savedGoals: {},
};

let editorState: EditorSnapshot = {
  isEditing: false,
  editingDashboardId: null,
  draftItems: null,
  savedLayouts: {},
  savedGoals: {},
};

const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): EditorSnapshot {
  return editorState;
}

function getServerSnapshot(): EditorSnapshot {
  return SERVER_EDITOR_SNAPSHOT;
}

function ensureLayoutCached(dashboardId: string): GridItem[] {
  if (editorState.savedLayouts[dashboardId]) {
    return editorState.savedLayouts[dashboardId];
  }
  const loaded = readSavedLayout(dashboardId);
  editorState = {
    ...editorState,
    savedLayouts: { ...editorState.savedLayouts, [dashboardId]: loaded },
  };
  return loaded;
}

function ensureGoalsCached(dashboardId: string): ResumoGoals {
  if (editorState.savedGoals[dashboardId]) {
    return editorState.savedGoals[dashboardId];
  }
  const loaded = readSavedGoals(dashboardId);
  editorState = {
    ...editorState,
    savedGoals: { ...editorState.savedGoals, [dashboardId]: loaded },
  };
  return loaded;
}

export function startEditing(dashboardId: string) {
  const base = ensureLayoutCached(dashboardId);
  editorState = {
    ...editorState,
    isEditing: true,
    editingDashboardId: dashboardId,
    draftItems: base.map((i) => ({ ...i })),
  };
  emit();
}

export function cancelEditing() {
  editorState = {
    ...editorState,
    isEditing: false,
    editingDashboardId: null,
    draftItems: null,
  };
  emit();
}

export function saveEditing(dashboardId: string) {
  const nextItems = (editorState.draftItems ?? ensureLayoutCached(dashboardId)).map((i) => ({
    ...i,
  }));
  try {
    localStorage.setItem(layoutKey(dashboardId), JSON.stringify(nextItems));
  } catch {
    /* ignore storage errors */
  }
  editorState = {
    ...editorState,
    isEditing: false,
    editingDashboardId: null,
    draftItems: null,
    savedLayouts: {
      ...editorState.savedLayouts,
      [dashboardId]: nextItems,
    },
  };
  emit();
}

export function resetToDefault() {
  if (!editorState.isEditing) return;
  editorState = {
    ...editorState,
    draftItems: DEFAULT_RESUMO_LAYOUT.map((i) => ({ ...i })),
  };
  emit();
}

export function moveOrResizeItem(updated: GridItem) {
  const current = editorState.draftItems;
  if (!editorState.isEditing || !current) return;
  const resolved = resolveGridCollisions(current, updated);
  editorState = {
    ...editorState,
    draftItems: resolved,
  };
  emit();
}

export function addWidget(id: ResumoWidgetId, pos?: { x: number; y: number }) {
  const current = editorState.draftItems;
  if (!editorState.isEditing || !current) return;
  const meta = WIDGET_MAP.get(id);
  if (!meta) return;

  const existing = current.find((item) => item.id === id);
  if (existing && !pos) return;

  const maxY = current.reduce((acc, item) => Math.max(acc, item.y + item.h), 0);
  const newItem: GridItem = clampItem({
    id,
    x: pos ? pos.x : 0,
    y: pos ? pos.y : maxY,
    w: existing?.w ?? meta.defaultW,
    h: existing?.h ?? meta.defaultH,
  });

  editorState = {
    ...editorState,
    draftItems: resolveGridCollisions(current, newItem),
  };
  emit();
}

export function removeWidget(id: ResumoWidgetId) {
  const current = editorState.draftItems;
  if (!editorState.isEditing || !current) return;
  editorState = {
    ...editorState,
    draftItems: current.filter((item) => item.id !== id),
  };
  emit();
}

export function copyLayoutFromDashboard(sourceDashboardId: string) {
  if (!editorState.isEditing) return;
  const sourceLayout = readSavedLayout(sourceDashboardId).map((i) => ({ ...i }));
  editorState = {
    ...editorState,
    draftItems: sourceLayout,
  };
  emit();
}

export function setGoalValue(
  dashboardId: string,
  goalId: "goal_net_revenue" | "goal_profit",
  amount: number,
) {
  const current = ensureGoalsCached(dashboardId);
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 100;
  const next: ResumoGoals = { ...current, [goalId]: safeAmount };
  try {
    localStorage.setItem(goalsKey(dashboardId), JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  editorState = {
    ...editorState,
    savedGoals: {
      ...editorState.savedGoals,
      [dashboardId]: next,
    },
  };
  emit();
}

export function useResumoEditor(dashboardId: string) {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const isEditingHere = snap.isEditing && snap.editingDashboardId === dashboardId;

  const savedLayout =
    snap.savedLayouts[dashboardId] ??
    (typeof window !== "undefined" ? readSavedLayout(dashboardId) : DEFAULT_RESUMO_LAYOUT);

  const items = isEditingHere && snap.draftItems ? snap.draftItems : savedLayout;

  const goals =
    snap.savedGoals[dashboardId] ??
    (typeof window !== "undefined" ? readSavedGoals(dashboardId) : DEFAULT_GOALS);

  return {
    isEditing: snap.isEditing,
    isEditingThisDashboard: isEditingHere,
    items,
    goals,
    startEditing,
    cancelEditing,
    saveEditing,
    resetToDefault,
    moveOrResizeItem,
    addWidget,
    removeWidget,
    copyLayoutFromDashboard,
    setGoalValue,
  };
}
