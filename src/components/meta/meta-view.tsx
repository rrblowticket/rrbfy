"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  FolderPlus,
  Inbox,
  Info,
  LayoutGrid,
  Plug,
  RefreshCw,
  Settings,
  Smartphone,
  X,
} from "lucide-react";
import type { MetaLevel, MetaPageData, MetaTableRow } from "@/lib/data/meta";
import type { ResumoPeriod } from "@/lib/data/resumo";
import {
  useDashboards,
  useNow,
} from "@/components/providers/dashboard-provider";
import { Switch } from "@/components/ui/switch";
import { Button, buttonClasses } from "@/components/ui/button";
import {
  cn,
  formatCurrency,
  formatDecimal,
  formatInteger,
  formatPercent,
} from "@/lib/utils";
import {
  DEFAULT_VISIBLE_COLUMNS_BY_LEVEL,
  getMetaEntityLabels,
  META_ADVANCED_STORAGE_KEY,
  META_BANNER_DISMISSED_KEY,
  META_COLUMNS_MAP,
  META_COLUMNS_STORAGE_KEY,
  parseStoredMetaAdvanced,
  parseStoredMetaColumns,
  type MetaAdvancedSettings,
  type MetaColumnId,
} from "./meta-columns-config";
import { MetaColumnsModal } from "./meta-columns-modal";
import { MetaAdvancedModal } from "./meta-advanced-modal";
import { MetaMobileView } from "./mobile/meta-mobile-view";

const TABS: {
  id: MetaLevel;
  label: string;
  Icon: typeof Inbox;
}[] = [
  { id: "accounts", label: "Contas", Icon: Inbox },
  { id: "campaigns", label: "Campanhas", Icon: FolderPlus },
  { id: "adsets", label: "Conjuntos", Icon: LayoutGrid },
  { id: "ads", label: "Anúncios", Icon: Smartphone },
];

const PERIODS: { value: ResumoPeriod; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "last_7d", label: "Últimos 7 dias" },
  { value: "this_month", label: "Este mês" },
  { value: "custom", label: "Personalizado" },
];

function formatShortDate(iso: string | null) {
  if (!iso) return "N/A";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "N/A";
  }
}

function relativeSync(ts: number | null, now: number | null) {
  if (ts === null || now === null) return "Atualizado agora mesmo";
  const mins = Math.max(0, Math.floor((now - ts) / 60_000));
  if (mins < 1) return "Atualizado agora mesmo";
  if (mins === 1) return "Atualizado há 1 minuto";
  if (mins < 60) return `Atualizado há ${mins} minutos`;
  const hrs = Math.floor(mins / 60);
  return `Atualizado há ${hrs} ${hrs === 1 ? "hora" : "horas"}`;
}

const emptySub = () => () => {};

function useLocalStorageSnapshot(key: string): string | null {
  return useSyncExternalStore(
    emptySub,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
}

type AggTotals = {
  budget: number;
  hasBudget: boolean;
  accountTotalSpent: number;
  hasAccountTotalSpent: boolean;
  sales: number;
  individualSales: number;
  productCosts: number;
  spend: number;
  revenue: number;
  grossRevenue: number;
  profit: number;
  ic: number;
  impressions: number;
  linkClicks: number;
  pageViews: number;
  reach: number;
  conversations: number;
  cpa: number | null;
  roas: number | null;
  margin: number | null;
  roi: number | null;
  cpi: number | null;
  cpc: number | null;
  ctr: number | null;
  cpm: number | null;
  costPerPageView: number | null;
  frequency: number | null;
  costPerConversation: number | null;
};

export function MetaView({ data }: { data: MetaPageData }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    current,
    refresh,
    refreshing,
    lastUpdated,
    syncMessage,
    registerCsvExport,
  } = useDashboards();
  const now = useNow();

  const urlTab = searchParams.get("tab");
  const tab: MetaLevel =
    urlTab === "accounts" ||
    urlTab === "campaigns" ||
    urlTab === "adsets" ||
    urlTab === "ads"
      ? urlTab
      : data.filters.tab;

  const [search, setSearch] = useState(data.filters.q);
  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, MetaTableRow["status"]>
  >({});
  const [selectedIdsByLevel, setSelectedIdsByLevel] = useState<
    Record<MetaLevel, string[]>
  >({
    accounts: [],
    campaigns: [],
    adsets: [],
    ads: [],
  });
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [advancedModalOpen, setAdvancedModalOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [discovering, setDiscovering] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [discoverNotice, setDiscoverNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // React 19 ESLint-safe localStorage reads with optimistic local state overrides
  const storedBannerRaw = useLocalStorageSnapshot(META_BANNER_DISMISSED_KEY);
  const [localBannerDismissed, setLocalBannerDismissed] = useState(false);
  const bannerDismissed = storedBannerRaw === "1" || localBannerDismissed;

  const storedAdvancedRaw = useLocalStorageSnapshot(META_ADVANCED_STORAGE_KEY);
  const [localAdvanced, setLocalAdvanced] = useState<MetaAdvancedSettings | null>(
    null,
  );
  const advancedSettings = useMemo(
    () => localAdvanced ?? parseStoredMetaAdvanced(storedAdvancedRaw),
    [localAdvanced, storedAdvancedRaw],
  );

  const activeDashboardKey = current?.id ?? "default";
  const storedColsKey = `${META_COLUMNS_STORAGE_KEY}:${activeDashboardKey}:${tab}`;
  const storedColsRaw = useLocalStorageSnapshot(storedColsKey);
  const [colsByDashboard, setColsByDashboard] = useState<
    Record<string, Partial<Record<MetaLevel, MetaColumnId[]>>>
  >({});
  const [showCreativesByDashboard, setShowCreativesByDashboard] = useState<
    Record<string, boolean>
  >({});
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsNotice, setPrefsNotice] = useState<{
    tone: "ok" | "warn" | "error";
    text: string;
  } | null>(null);

  const visibleColumns = useMemo(
    () =>
      colsByDashboard[activeDashboardKey]?.[tab] ??
      parseStoredMetaColumns(storedColsRaw, tab),
    [colsByDashboard, activeDashboardKey, storedColsRaw, tab],
  );
  const showCreatives = showCreativesByDashboard[activeDashboardKey] ?? false;

  // Sync per-level column preferences & showCreatives from database (strictly per dashboard)
  useEffect(() => {
    const dashId = current?.id;
    if (!dashId) return;
    let cancelled = false;
    fetch(`/api/meta/preferences?dashboardId=${encodeURIComponent(dashId)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            ok?: boolean;
            preferences?: Partial<Record<MetaLevel, MetaColumnId[]>>;
            showCreatives?: boolean;
            migrationPending?: boolean;
          } | null,
        ) => {
          if (cancelled || !json?.ok) return;
          if (json.preferences && Object.keys(json.preferences).length > 0) {
            setColsByDashboard((prev) => ({
              ...prev,
              [dashId]: { ...json.preferences },
            }));
          }
          if (typeof json.showCreatives === "boolean") {
            setShowCreativesByDashboard((prev) => ({
              ...prev,
              [dashId]: json.showCreatives as boolean,
            }));
          }
        },
      )
      .catch(() => {
        /* localStorage fallback scoped to this dashboard remains active */
      });
    return () => {
      cancelled = true;
    };
  }, [current?.id]);

  // Close toolbar dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    function handleOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [dropdownOpen]);

  const updateParams = useCallback(
    (patch: Record<string, string>) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(patch).forEach(([k, v]) => {
        if (
          k === "status" &&
          v === "all" &&
          advancedSettings.defaultStatus !== "all"
        ) {
          params.set("status", "all");
        } else if (k === "bm" && v === "all") {
          params.set("bm", "all");
        } else if (!v || v === "all") {
          params.delete(k);
        } else {
          params.set(k, v);
        }
      });
      if (patch.periodo && patch.periodo !== "custom") {
        params.delete("from");
        params.delete("to");
      }
      const qs = params.toString();
      router.push(qs ? `/meta?${qs}` : "/meta");
    },
    [router, searchParams, advancedSettings.defaultStatus],
  );

  const hasExplicitBmParam = searchParams.has("bm");
  const activeSelectedAccount = useMemo(() => {
    if (data.filters.conta !== "all") {
      return data.options.accounts.find((a) => a.id === data.filters.conta) ?? null;
    }
    return (
      data.options.accounts.find((a) => a.id === data.options.selectedAccountId) ??
      null
    );
  }, [
    data.filters.conta,
    data.options.accounts,
    data.options.selectedAccountId,
  ]);

  const effectiveBm =
    data.filters.bm !== "all"
      ? data.filters.bm
      : hasExplicitBmParam
        ? "all"
        : activeSelectedAccount?.businessId ??
          data.options.selectedBusinessId ??
          "all";

  const effectiveConta =
    data.filters.conta !== "all"
      ? data.filters.conta
      : data.filters.bm !== "all"
        ? "all"
        : hasExplicitBmParam
          ? "all"
          : data.options.selectedAccountId ?? "all";

  const visibleAccountsForBm = useMemo(() => {
    if (effectiveBm === "all") return data.options.accounts;
    return data.options.accounts.filter((a) => a.businessId === effectiveBm);
  }, [data.options.accounts, effectiveBm]);

  async function persistMetaAccountSelection(accountId: string) {
    setSwitchingAccount(true);
    setDiscoverNotice(null);
    try {
      const res = await fetch("/api/meta/select-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dashboard_id: current?.id ?? null,
          account_id: accountId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setDiscoverNotice({
          ok: false,
          text: json.error ?? "Não foi possível selecionar esta conta Meta.",
        });
      }
    } catch {
      setDiscoverNotice({
        ok: false,
        text: "Falha de rede ao trocar a conta Meta.",
      });
    } finally {
      setSwitchingAccount(false);
    }
  }

  async function handleBmChange(nextBm: string) {
    if (nextBm === "all") {
      updateParams({ bm: "all", conta: "all" });
      return;
    }
    const bmAccounts = data.options.accounts.filter(
      (a) => a.businessId === nextBm,
    );
    if (bmAccounts.length === 1) {
      const only = bmAccounts[0];
      await persistMetaAccountSelection(only.id);
      updateParams({ bm: nextBm, conta: only.id });
      await refresh();
      return;
    }
    updateParams({ bm: nextBm, conta: "all" });
  }

  async function handleContaChange(nextConta: string) {
    if (nextConta === "all") {
      updateParams({
        bm: effectiveBm !== "all" ? effectiveBm : "all",
        conta: "all",
      });
      return;
    }
    const target = data.options.accounts.find((a) => a.id === nextConta);
    if (target) {
      await persistMetaAccountSelection(target.id);
      updateParams({ bm: target.businessId, conta: target.id });
      await refresh();
    } else {
      updateParams({ conta: nextConta });
    }
  }

  const entityLabels = getMetaEntityLabels(tab);

  const selectedAccounts = selectedIdsByLevel.accounts;
  const selectedCampaigns = selectedIdsByLevel.campaigns;
  const selectedAdsets = selectedIdsByLevel.adsets;
  const selectedCurrent = selectedIdsByLevel[tab];

  // Apply parent drill-down selections cleanly
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = data.rowsByLevel[tab];
    return base
      .map((r) => ({
        ...r,
        status: statusOverrides[r.id] ?? r.status,
      }))
      .filter((r) => {
        if (
          tab !== "accounts" &&
          selectedAccounts.length > 0 &&
          !selectedAccounts.includes(r.accountId)
        ) {
          return false;
        }
        if (
          advancedSettings.ignoreUnselected &&
          (tab === "adsets" || tab === "ads") &&
          selectedCampaigns.length === 0
        ) {
          return false;
        }
        if (
          (tab === "adsets" || tab === "ads") &&
          selectedCampaigns.length > 0 &&
          (!r.campaignId || !selectedCampaigns.includes(r.campaignId))
        ) {
          return false;
        }
        if (
          tab === "ads" &&
          selectedAdsets.length > 0 &&
          (!r.adsetId || !selectedAdsets.includes(r.adsetId))
        ) {
          return false;
        }
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          r.externalId.toLowerCase().includes(q)
        );
      });
  }, [
    data.rowsByLevel,
    tab,
    search,
    statusOverrides,
    selectedAccounts,
    selectedCampaigns,
    selectedAdsets,
    advancedSettings.ignoreUnselected,
  ]);

  const effectiveStatusFilter = searchParams.has("status")
    ? data.filters.status
    : advancedSettings.defaultStatus !== "all"
      ? advancedSettings.defaultStatus
      : data.filters.status;

  const displayedRows = useMemo(() => {
    if (
      !searchParams.has("status") &&
      advancedSettings.defaultStatus !== "all"
    ) {
      return rows.filter((r) => r.status === advancedSettings.defaultStatus);
    }
    return rows;
  }, [rows, searchParams, advancedSettings.defaultStatus]);

  const totals = useMemo<AggTotals>(() => {
    const sum = displayedRows.reduce(
      (acc, r) => {
        if (r.budget !== null && r.budget > 0) {
          acc.budget += r.budget;
          acc.hasBudget = true;
        }
        if (r.accountTotalSpent !== null && r.accountTotalSpent > 0) {
          acc.accountTotalSpent += r.accountTotalSpent;
          acc.hasAccountTotalSpent = true;
        }
        acc.sales += r.sales;
        acc.individualSales += r.individualSales;
        acc.productCosts += r.productCosts;
        acc.spend += r.spend;
        acc.revenue += r.revenue;
        acc.grossRevenue += r.grossRevenue;
        acc.ic += r.ic;
        acc.impressions += r.impressions;
        acc.linkClicks += r.linkClicks;
        acc.pageViews += r.pageViews;
        acc.reach += r.reach;
        acc.conversations += r.conversations;
        return acc;
      },
      {
        budget: 0,
        hasBudget: false,
        accountTotalSpent: 0,
        hasAccountTotalSpent: false,
        sales: 0,
        individualSales: 0,
        productCosts: 0,
        spend: 0,
        revenue: 0,
        grossRevenue: 0,
        ic: 0,
        impressions: 0,
        linkClicks: 0,
        pageViews: 0,
        reach: 0,
        conversations: 0,
      },
    );
    const profit = sum.revenue - sum.spend - sum.productCosts;
    const totalCost = sum.spend + sum.productCosts;
    const hasTraffic = sum.impressions > 0;
    return {
      ...sum,
      profit,
      cpa: sum.sales > 0 ? sum.spend / sum.sales : null,
      roas: sum.spend > 0 ? sum.revenue / sum.spend : null,
      margin: sum.revenue > 0 ? (profit / sum.revenue) * 100 : null,
      roi: totalCost > 0 ? sum.revenue / totalCost : null,
      cpi: sum.ic > 0 ? sum.spend / sum.ic : null,
      cpc:
        sum.linkClicks > 0
          ? sum.spend / sum.linkClicks
          : hasTraffic
            ? 0
            : null,
      ctr: hasTraffic ? (sum.linkClicks / sum.impressions) * 100 : null,
      cpm: hasTraffic ? (sum.spend / sum.impressions) * 1000 : null,
      costPerPageView: sum.pageViews > 0 ? sum.spend / sum.pageViews : null,
      frequency: sum.reach > 0 ? sum.impressions / sum.reach : null,
      costPerConversation:
        sum.conversations > 0 ? sum.spend / sum.conversations : null,
    };
  }, [displayedRows]);

  const exportCsv = useCallback(() => {
    const activeDefs = visibleColumns
      .map((id) => META_COLUMNS_MAP.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const headers = [
      "Status",
      entityLabels.headerLabel,
      "ID",
      ...activeDefs.map((c) => c.pillLabel),
    ];

    const rawValue = (r: MetaTableRow, id: MetaColumnId): string | number => {
      switch (id) {
        case "cardCycle":
          return r.cardCycle ?? "N/A";
        case "creditCard":
          return r.creditCard ?? "N/A";
        case "accountStatus":
          return r.accountStatusLabel ?? r.statusLabelPtBr;
        case "accountTotalSpent":
          return r.accountTotalSpent !== null
            ? formatDecimal(r.accountTotalSpent)
            : "N/A";
        case "budget":
          return r.budget !== null ? formatDecimal(r.budget) : "N/A";
        case "lastUpdatedAt":
          return formatShortDate(r.lastUpdatedAt);
        case "sales":
          return r.sales;
        case "individualSales":
          return r.individualSales;
        case "cpa":
          return r.cpa !== null ? formatDecimal(r.cpa) : "N/A";
        case "productCosts":
          return formatDecimal(r.productCosts);
        case "conversations":
          return r.conversations;
        case "costPerConversation":
          return r.costPerConversation !== null
            ? formatDecimal(r.costPerConversation)
            : "N/A";
        case "spend":
          return formatDecimal(r.spend);
        case "revenue":
          return formatDecimal(r.revenue);
        case "profit":
          return formatDecimal(r.profit);
        case "roas":
          return r.roas !== null ? formatDecimal(r.roas) : "N/A";
        case "margin":
          return r.margin !== null ? formatDecimal(r.margin) : "N/A";
        case "roi":
          return r.roi !== null ? formatDecimal(r.roi) : "N/A";
        case "ic":
          return r.ic;
        case "cpi":
          return r.cpi !== null ? formatDecimal(r.cpi) : "N/A";
        case "cpc":
          return r.cpc !== null ? formatDecimal(r.cpc) : "N/A";
        case "ctr":
          return r.ctr !== null ? formatDecimal(r.ctr) : "N/A";
        case "cpm":
          return r.cpm !== null ? formatDecimal(r.cpm) : "N/A";
        case "impressions":
          return r.impressions;
        case "linkClicks":
          return r.linkClicks;
        case "pageViews":
          return r.pageViews;
        case "costPerPageView":
          return r.costPerPageView !== null
            ? formatDecimal(r.costPerPageView)
            : "N/A";
        case "reach":
          return r.reach;
        case "frequency":
          return r.frequency !== null ? formatDecimal(r.frequency) : "N/A";
        case "bidCap":
          return r.bidCap !== null ? formatDecimal(r.bidCap) : "N/A";
        case "minSpend":
          return r.minSpend !== null ? formatDecimal(r.minSpend) : "N/A";
        case "maxSpend":
          return r.maxSpend !== null ? formatDecimal(r.maxSpend) : "N/A";
      }
    };

    const escape = (v: string | number) =>
      `"${String(v).replace(/"/g, '""')}"`;

    const csvRows = [
      headers.map(escape).join(";"),
      ...displayedRows.map((r) =>
        [
          r.statusLabelPtBr,
          r.name,
          r.externalId,
          ...activeDefs.map((c) => rawValue(r, c.id)),
        ]
          .map(escape)
          .join(";"),
      ),
    ];

    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rrbfy-meta-${tab}-${data.filters.from}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [
    visibleColumns,
    entityLabels.headerLabel,
    displayedRows,
    tab,
    data.filters.from,
  ]);

  useEffect(() => {
    registerCsvExport(exportCsv);
    return () => registerCsvExport(null);
  }, [registerCsvExport, exportCsv]);

  async function onToggleStatus(row: MetaTableRow, active: boolean) {
    const next: MetaTableRow["status"] = active ? "active" : "paused";
    setStatusOverrides((prev) => ({ ...prev, [row.id]: next }));
    await fetch("/api/meta/status", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        level: tab,
        externalId: tab === "accounts" ? row.id : row.externalId,
        active,
      }),
    }).catch(() => null);
  }

  async function handleDiscoverMetaAccounts() {
    setDiscovering(true);
    setDiscoverNotice(null);
    try {
      const res = await fetch("/api/meta/refresh-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dashboard_id: current?.id ?? null }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        discovered?: number;
        added?: number;
        error?: string | null;
        warning?: string | null;
      };
      if (!res.ok || !json.ok) {
        setDiscoverNotice({
          ok: false,
          text:
            json.error ??
            json.warning ??
            "Não foi possível buscar novas contas na Meta.",
        });
      } else {
        const added = Number(json.added ?? 0);
        const discovered = Number(json.discovered ?? 0);
        setDiscoverNotice({
          ok: true,
          text:
            added > 0
              ? `${discovered} conta(s) encontrada(s) (${added} nova(s)). Vá em Integrações → Etapa 3 para selecionar a conta com seus anúncios ativos.`
              : `${discovered} conta(s) encontrada(s) na Meta. Confira a conta selecionada em Integrações → Etapa 3.`,
        });
        router.refresh();
      }
    } catch {
      setDiscoverNotice({
        ok: false,
        text: "Falha de rede ao consultar contas na Meta.",
      });
    } finally {
      setDiscovering(false);
    }
  }

  function handleSaveColumns(next: MetaColumnId[]) {
    setColsByDashboard((prev) => ({
      ...prev,
      [activeDashboardKey]: {
        ...(prev[activeDashboardKey] ?? {}),
        [tab]: next,
      },
    }));
    try {
      localStorage.setItem(storedColsKey, JSON.stringify(next));
    } catch {
      /* ignore storage errors */
    }
    const dashId = current?.id;
    if (!dashId) return;
    setSavingPrefs(true);
    setPrefsNotice(null);
    fetch("/api/meta/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dashboardId: dashId,
        level: tab,
        visibleColumns: next,
      }),
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; persistedToServer?: boolean; migrationPending?: boolean; error?: string }
          | null;
        if (!res.ok || !json?.ok) {
          setPrefsNotice({
            tone: "error",
            text: json?.error || "Falha ao salvar métricas no servidor (mantido apenas neste navegador).",
          });
          return;
        }
        if (json.migrationPending || json.persistedToServer === false) {
          setPrefsNotice({
            tone: "warn",
            text: "Preferências salvas localmente (aguardando migration 017 no banco).",
          });
          return;
        }
        setPrefsNotice({
          tone: "ok",
          text: "Preferências de métricas salvas na sua conta.",
        });
      })
      .catch(() => {
        setPrefsNotice({
          tone: "error",
          text: "Sem conexão para salvar no servidor (mantido apenas neste navegador).",
        });
      })
      .finally(() => {
        setSavingPrefs(false);
      });
  }

  function handleToggleShowCreatives(next: boolean) {
    setShowCreativesByDashboard((prev) => ({ ...prev, [activeDashboardKey]: next }));
    const dashId = current?.id;
    if (!dashId) return;
    setPrefsNotice(null);
    fetch("/api/meta/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dashboardId: dashId,
        level: "ads",
        showCreatives: next,
      }),
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; persistedToServer?: boolean; migrationPending?: boolean }
          | null;
        if (!res.ok || !json?.ok) {
          setPrefsNotice({
            tone: "error",
            text: "Não foi possível salvar a preferência de criativos no servidor.",
          });
        } else if (json.migrationPending || json.persistedToServer === false) {
          setPrefsNotice({
            tone: "warn",
            text: "Preferência de criativos aplicada apenas nesta sessão (aguardando migration 017).",
          });
        }
      })
      .catch(() => {
        setPrefsNotice({
          tone: "error",
          text: "Falha de conexão ao salvar preferência de criativos.",
        });
      });
  }

  function handleSaveAdvanced(next: MetaAdvancedSettings) {
    setLocalAdvanced(next);
    try {
      localStorage.setItem(META_ADVANCED_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore storage errors */
    }
    if (next.defaultStatus !== data.filters.status) {
      updateParams({ status: next.defaultStatus });
    }
  }

  function toggleRowSelection(id: string) {
    setSelectedIdsByLevel((prev) => {
      const list = prev[tab];
      const next = list.includes(id)
        ? list.filter((x) => x !== id)
        : [...list, id];
      return { ...prev, [tab]: next };
    });
  }

  function toggleAllVisible() {
    const visibleIds = displayedRows.map((r) => r.id);
    const allSelected =
      visibleIds.length > 0 &&
      visibleIds.every((id) => selectedCurrent.includes(id));
    setSelectedIdsByLevel((prev) => ({
      ...prev,
      [tab]: allSelected ? [] : visibleIds,
    }));
  }

  function drillDown(row: MetaTableRow) {
    if (tab === "ads") return;
    const nextTab: MetaLevel =
      tab === "accounts"
        ? "campaigns"
        : tab === "campaigns"
          ? "adsets"
          : "ads";
    setSelectedIdsByLevel((prev) => ({
      ...prev,
      [tab]: [row.id],
      ...(tab === "accounts" ? { campaigns: [], adsets: [] } : {}),
      ...(tab === "campaigns" ? { adsets: [] } : {}),
    }));
    updateParams({ tab: nextTab });
  }

  const allVisibleSelected =
    displayedRows.length > 0 &&
    displayedRows.every((r) => selectedCurrent.includes(r.id));

  const unattributedCount = data.metaConnection.unattributedSalesCount;
  const trackedAccounts = data.metaConnection.trackedAccounts;
  const hasConnectionIssue =
    trackedAccounts.some((a) => Boolean(a.error)) ||
    (trackedAccounts.length > 0 &&
      data.rowsByLevel.campaigns.length === 0 &&
      data.rowsByLevel.ads.length === 0);

  function renderCell(row: MetaTableRow, colId: MetaColumnId) {
    switch (colId) {
      case "cardCycle":
        return <span className="text-[#9aa8c3]">{row.cardCycle ?? "N/A"}</span>;
      case "creditCard":
        return (
          <span className="block max-w-[160px] truncate text-[#c7d2e6]">
            {row.creditCard ?? "N/A"}
          </span>
        );
      case "accountStatus": {
        const label = row.accountStatusLabel ?? row.statusLabelPtBr;
        const tone =
          row.status === "active"
            ? "bg-[#15803d]/25 text-[#4ade80] border-[#15803d]/50"
            : row.status === "with_issues"
              ? "bg-[#b45309]/25 text-[#fbbf24] border-[#b45309]/50"
              : "bg-white/10 text-[#b9c6df] border-white/15";
        return (
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
              tone,
            )}
          >
            {label}
          </span>
        );
      }
      case "accountTotalSpent":
        return row.accountTotalSpent !== null
          ? formatCurrency(row.accountTotalSpent)
          : "N/A";
      case "budget":
        return row.budget !== null && row.budget > 0 ? (
          <span title={row.budgetType ?? undefined}>
            {formatCurrency(row.budget)}
          </span>
        ) : (
          <span className="text-[#c7d2e6]">N/A</span>
        );
      case "lastUpdatedAt":
        return (
          <span className="text-[#c7d2e6]">
            {formatShortDate(row.lastUpdatedAt)}
          </span>
        );
      case "sales":
        return formatInteger(row.sales);
      case "individualSales":
        return formatInteger(row.individualSales);
      case "cpa":
        return row.cpa !== null ? formatCurrency(row.cpa) : "N/A";
      case "productCosts":
        return formatCurrency(row.productCosts);
      case "conversations":
        return formatInteger(row.conversations);
      case "costPerConversation":
        return row.costPerConversation !== null
          ? formatCurrency(row.costPerConversation)
          : "N/A";
      case "spend":
        return formatCurrency(row.spend);
      case "revenue":
        return formatCurrency(row.revenue);
      case "profit":
        return (
          <span
            className={cn(
              row.profit < 0
                ? "text-[#ef4444]"
                : row.profit > 0
                  ? "text-[#22c55e]"
                  : "text-[#e5ecf6]",
            )}
          >
            {formatCurrency(row.profit)}
          </span>
        );
      case "roas":
        return row.roas !== null ? (
          <span
            className={cn(
              row.roas < 1
                ? "text-[#ef4444]"
                : row.roas >= 1
                  ? "text-[#22c55e]"
                  : "",
            )}
          >
            {formatDecimal(row.roas)}
          </span>
        ) : (
          "N/A"
        );
      case "margin":
        return row.margin !== null ? (
          <span
            className={cn(
              row.margin < 0
                ? "text-[#ef4444]"
                : row.margin > 0
                  ? "text-[#22c55e]"
                  : "",
            )}
          >
            {formatPercent(row.margin)}
          </span>
        ) : (
          "N/A"
        );
      case "roi":
        return row.roi !== null ? (
          <span
            className={cn(
              row.roi < 1
                ? "text-[#ef4444]"
                : row.roi >= 1
                  ? "text-[#22c55e]"
                  : "",
            )}
          >
            {formatDecimal(row.roi)}
          </span>
        ) : (
          "N/A"
        );
      case "ic":
        return formatInteger(row.ic);
      case "cpi":
        return row.cpi !== null ? formatCurrency(row.cpi) : "N/A";
      case "cpc":
        return row.cpc !== null ? formatCurrency(row.cpc) : "N/A";
      case "ctr":
        return row.ctr !== null ? formatPercent(row.ctr) : "N/A";
      case "cpm":
        return row.cpm !== null ? formatCurrency(row.cpm) : "N/A";
      case "impressions":
        return formatInteger(row.impressions);
      case "linkClicks":
        return formatInteger(row.linkClicks);
      case "pageViews":
        return formatInteger(row.pageViews);
      case "costPerPageView":
        return row.costPerPageView !== null
          ? formatCurrency(row.costPerPageView)
          : "N/A";
      case "reach":
        return formatInteger(row.reach);
      case "frequency":
        return row.frequency !== null ? formatDecimal(row.frequency) : "N/A";
      case "bidCap":
        return row.bidCap !== null && row.bidCap > 0
          ? formatCurrency(row.bidCap)
          : "N/A";
      case "minSpend":
        return row.minSpend !== null && row.minSpend > 0
          ? formatCurrency(row.minSpend)
          : "N/A";
      case "maxSpend":
        return row.maxSpend !== null && row.maxSpend > 0
          ? formatCurrency(row.maxSpend)
          : "N/A";
    }
  }

  function renderFooterCell(colId: MetaColumnId) {
    switch (colId) {
      case "cardCycle":
      case "creditCard":
      case "accountStatus":
      case "lastUpdatedAt":
      case "bidCap":
      case "minSpend":
      case "maxSpend":
        return "N/A";
      case "accountTotalSpent":
        return totals.hasAccountTotalSpent
          ? formatCurrency(totals.accountTotalSpent)
          : "N/A";
      case "budget":
        return formatCurrency(totals.hasBudget ? totals.budget : 0);
      case "sales":
        return formatInteger(totals.sales);
      case "individualSales":
        return formatInteger(totals.individualSales);
      case "cpa":
        return totals.cpa !== null ? formatCurrency(totals.cpa) : "N/A";
      case "productCosts":
        return formatCurrency(totals.productCosts);
      case "conversations":
        return formatInteger(totals.conversations);
      case "costPerConversation":
        return totals.costPerConversation !== null
          ? formatCurrency(totals.costPerConversation)
          : "N/A";
      case "spend":
        return formatCurrency(totals.spend);
      case "revenue":
        return formatCurrency(totals.revenue);
      case "profit":
        return (
          <span
            className={cn(
              totals.profit < 0
                ? "text-[#ef4444]"
                : totals.profit > 0
                  ? "text-[#22c55e]"
                  : "",
            )}
          >
            {formatCurrency(totals.profit)}
          </span>
        );
      case "roas":
        return totals.roas !== null ? (
          <span
            className={cn(
              totals.roas < 1 ? "text-[#ef4444]" : "text-[#22c55e]",
            )}
          >
            {formatDecimal(totals.roas)}
          </span>
        ) : (
          "N/A"
        );
      case "margin":
        return totals.margin !== null ? (
          <span
            className={cn(
              totals.margin < 0 ? "text-[#ef4444]" : "text-[#22c55e]",
            )}
          >
            {formatPercent(totals.margin)}
          </span>
        ) : (
          "N/A"
        );
      case "roi":
        return totals.roi !== null ? (
          <span
            className={cn(
              totals.roi < 1 ? "text-[#ef4444]" : "text-[#22c55e]",
            )}
          >
            {formatDecimal(totals.roi)}
          </span>
        ) : (
          "N/A"
        );
      case "ic":
        return formatInteger(totals.ic);
      case "cpi":
        return totals.cpi !== null ? formatCurrency(totals.cpi) : "N/A";
      case "cpc":
        return totals.cpc !== null ? formatCurrency(totals.cpc) : "N/A";
      case "ctr":
        return totals.ctr !== null ? formatPercent(totals.ctr) : "N/A";
      case "cpm":
        return totals.cpm !== null ? formatCurrency(totals.cpm) : "N/A";
      case "impressions":
        return formatInteger(totals.impressions);
      case "linkClicks":
        return formatInteger(totals.linkClicks);
      case "pageViews":
        return formatInteger(totals.pageViews);
      case "costPerPageView":
        return totals.costPerPageView !== null
          ? formatCurrency(totals.costPerPageView)
          : "N/A";
      case "reach":
        return formatInteger(totals.reach);
      case "frequency":
        return totals.frequency !== null
          ? formatDecimal(totals.frequency)
          : "N/A";
    }
  }

  return (
    <div className="space-y-3">
      {/* Mobile-first Meta Ads experience (< md) */}
      <MetaMobileView
        key={activeDashboardKey}
        dashboardId={current?.id ?? ""}
        tab={tab}
        rows={displayedRows}
        allRowsByLevel={data.rowsByLevel}
        visibleColumns={visibleColumns}
        search={search}
        statusFilter={effectiveStatusFilter}
        savingPrefs={savingPrefs}
        showCreatives={showCreatives}
        prefsNotice={prefsNotice}
        onToggleShowCreatives={handleToggleShowCreatives}
        onTabChange={(nextTab) => updateParams({ tab: nextTab })}
        onSearchChange={(q) => setSearch(q)}
        onStatusFilterChange={(next) => updateParams({ status: next })}
        onSaveColumns={handleSaveColumns}
        onRefresh={refresh}
        onStatusConfirmed={(rowId, nextStatus) =>
          setStatusOverrides((prev) => ({ ...prev, [rowId]: nextStatus }))
        }
      />

      {/* Desktop UTMfy view (md+) — preserved intact */}
      <div className="hidden space-y-3 md:block">
      {/* 1. Folder Tabs (flush at top matching UTMfy Anexos 4–6) */}
      <div
        role="tablist"
        aria-label="Nível Meta Ads"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
      >
        {TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`meta-tab-${id}`}
              aria-selected={active}
              onClick={() => updateParams({ tab: id })}
              className={cn(
                "flex h-11 items-center gap-2.5 rounded-t-lg border-x border-t px-4 text-sm font-medium transition-colors",
                active
                  ? "border-[#2f3d5c] border-b-2 border-b-[#0066ff] bg-[#1e273a] text-[#1a75ff]"
                  : "border-[#253048] border-b border-b-[#253048] bg-[#1a2233] text-[#c3cee2] hover:bg-[#1e273a] hover:text-white",
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{label}</span>
              <span
                className={cn(
                  "metric ml-auto rounded px-1.5 py-0.5 text-[10px]",
                  active
                    ? "bg-[#0066ff]/20 text-[#60a5fa]"
                    : "bg-white/5 text-[#8e9db8]",
                )}
              >
                {data.rowsByLevel[id].length}
              </span>
            </button>
          );
        })}
      </div>

      {/* 2. Toolbar Row (Segmented 4-icon bar + Green Tracking Pill + Sync Controls) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-3">
          {/* 4-icon Segmented Toolbar */}
          <div className="relative flex items-center" ref={dropdownRef}>
            <div className="inline-flex h-9 items-center divide-x divide-[#2d3b59] overflow-hidden rounded-md border border-[#2d3b59] bg-[#212b40]">
              <button
                type="button"
                title="Personalizar colunas"
                aria-label="Personalizar colunas"
                onClick={() => setColumnsModalOpen(true)}
                className="grid h-full w-10 place-items-center text-[#b8c4db] transition-colors hover:bg-white/5 hover:text-white"
              >
                <Settings className="size-4" />
              </button>
              <button
                type="button"
                title="Exportar CSV"
                aria-label="Exportar CSV"
                onClick={exportCsv}
                disabled={displayedRows.length === 0}
                className="grid h-full w-10 place-items-center text-[#b8c4db] transition-colors hover:bg-white/5 hover:text-white disabled:opacity-40"
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                title="Configurações avançadas"
                aria-label="Configurações avançadas"
                onClick={() => setAdvancedModalOpen(true)}
                className="grid h-full w-10 place-items-center text-[#b8c4db] transition-colors hover:bg-white/5 hover:text-white"
              >
                <Activity className="size-4" />
              </button>
              <button
                type="button"
                title="Mais opções"
                aria-label="Mais opções"
                onClick={() => setDropdownOpen((v) => !v)}
                className="grid h-full w-9 place-items-center text-[#b8c4db] transition-colors hover:bg-white/5 hover:text-white"
              >
                <ChevronDown className="size-4" />
              </button>
            </div>

            {dropdownOpen && (
              <div className="absolute top-10 left-0 z-30 w-56 overflow-hidden rounded-md border border-[#2f3e5e] bg-[#1e273a] py-1 text-xs text-[#e5ecf6] shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    setSelectedIdsByLevel({
                      accounts: [],
                      campaigns: [],
                      adsets: [],
                      ads: [],
                    });
                  }}
                  className="flex w-full items-center px-3.5 py-2 text-left hover:bg-white/5"
                >
                  Limpar seleção de itens
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    handleSaveColumns([...DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[tab]]);
                  }}
                  className="flex w-full items-center px-3.5 py-2 text-left hover:bg-white/5"
                >
                  Restaurar colunas padrão
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    void handleDiscoverMetaAccounts();
                  }}
                  className="flex w-full items-center px-3.5 py-2 text-left hover:bg-white/5"
                >
                  Buscar novas contas Meta
                </button>
              </div>
            )}
          </div>

          {/* Green / Amber Tracking Status Pill */}
          {unattributedCount === 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1fa055] px-3 py-1 text-[11px] font-semibold text-white shadow-sm">
              <CheckCircle2 className="size-3.5 shrink-0" />
              Todas as vendas trackeadas
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#b45309] px-3 py-1 text-[11px] font-semibold text-white shadow-sm">
              <AlertTriangle className="size-3.5 shrink-0" />
              {unattributedCount}{" "}
              {unattributedCount === 1
                ? "venda sem UTM atribuída"
                : "vendas sem UTM atribuída"}
            </span>
          )}
        </div>

        {/* Right: timestamp + bright blue Atualizar */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-[#b5c2d9]">
            {relativeSync(lastUpdated, now)}
          </span>
          <button
            id="meta-sync-btn"
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex h-9 min-w-[116px] items-center justify-center gap-2 rounded-md bg-[#0066ff] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1a75ff] disabled:opacity-60"
          >
            {refreshing && <RefreshCw className="size-3.5 animate-spin" />}
            {refreshing ? "Atualizando..." : "Atualizar"}
          </button>
        </div>
      </div>

      {/* Sync feedback toast */}
      {syncMessage && (
        <div className="rounded-md border border-[#2d4a7c] bg-[#172844] px-4 py-2 text-xs text-[#dbeafe]">
          {syncMessage}
        </div>
      )}

      {/* Discover Meta accounts feedback */}
      {discoverNotice && (
        <div
          role={discoverNotice.ok ? "status" : "alert"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-md border px-4 py-2 text-xs",
            discoverNotice.ok
              ? "border-[#15803d]/50 bg-[#15803d]/15 text-[#bbf7d0]"
              : "border-[#b91c1c]/50 bg-[#b91c1c]/15 text-[#fecaca]",
          )}
        >
          <span>{discoverNotice.text}</span>
          <button
            type="button"
            onClick={() => setDiscoverNotice(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Fechar aviso"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* 3. Dismissible Amber Front-end Banner (Exact UTMfy copy from Anexos 4–6) */}
      {!bannerDismissed && (
        <div className="relative rounded-md border border-[#6e4a18] bg-[#2a2219] px-4 py-3 pr-10 text-xs">
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setLocalBannerDismissed(true)}
            className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded text-[#f59e0b]/80 transition-colors hover:bg-white/5 hover:text-[#fbbf24]"
          >
            <X className="size-4" />
          </button>
          <p className="font-semibold text-[#f59e0b]">
            Visualizar apenas front-end
          </p>
          <p className="mt-1.5 text-[#f59e0b]/90">
            Para ver apenas as vendas do produto principal (front-end), use o
            filtro de produtos. Deixe em &quot;Qualquer&quot; para ver todas as
            vendas.
          </p>
          <button
            type="button"
            onClick={() => {
              setLocalBannerDismissed(true);
              try {
                localStorage.setItem(META_BANNER_DISMISSED_KEY, "1");
              } catch {
                /* ignore */
              }
            }}
            className="mt-2 font-medium text-[#f59e0b] italic underline underline-offset-2 transition-colors hover:text-[#fbbf24]"
          >
            Compreendo e não quero que essa mensagem volte a aparecer.
          </button>
        </div>
      )}

      {/* Compact connection notice if tracked account has 0 campaigns/ads or API error */}
      {hasConnectionIssue && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#32466b] bg-[#192338] px-4 py-2.5 text-xs text-[#dce4f3]">
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-[#f59e0b]" />
            <div className="min-w-0">
              <p className="font-medium text-white">
                {trackedAccounts.map((a) => `${a.name} (${a.externalId})`).join(", ")}:{" "}
                {trackedAccounts.some((a) => a.error)
                  ? trackedAccounts.find((a) => a.error)?.error
                  : "0 campanhas e 0 anúncios encontrados nesta conta."}
              </p>
              <p className="mt-0.5 text-[11px] text-[#9aa8c3]">
                Se os seus anúncios ativos estão em outra conta do Portfólio Empresarial (ex.: IAB2), clique em buscar novas contas e selecione-a em Integrações.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={discovering}
              onClick={() => void handleDiscoverMetaAccounts()}
            >
              <RefreshCw className={cn(discovering && "animate-spin")} />
              {discovering ? "Buscando..." : "Buscar novas contas Meta"}
            </Button>
            <Link
              href="/integracoes?step=3"
              className={buttonClasses({ variant: "primary", size: "sm" })}
            >
              <Plug /> Trocar conta
            </Link>
          </div>
        </div>
      )}

      {/* 4. 6-Column Filter Bar (UTMfy layout + Portfólio BM -> Conta de Anúncio cascade) */}
      <div className="space-y-2.5 pt-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {/* Col 1: Name filter */}
          <div>
            <label
              htmlFor="meta-search"
              className="mb-1.5 block text-[11px] font-medium text-[#c5d0e4]"
            >
              {entityLabels.filterNameLabel}
            </label>
            <input
              id="meta-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por nome"
              className="h-9 w-full rounded-md border border-[#32405e] bg-[#1e273a] px-3 text-xs text-white placeholder-[#7f8ea9] outline-none transition-colors focus:border-[#0066ff]"
            />
          </div>

          {/* Col 2: Status filter */}
          <div>
            <label
              htmlFor="meta-status"
              className="mb-1.5 block text-[11px] font-medium text-[#c5d0e4]"
            >
              {entityLabels.filterStatusLabel}
            </label>
            <div className="relative">
              <select
                id="meta-status"
                value={effectiveStatusFilter}
                onChange={(e) => updateParams({ status: e.target.value })}
                className="h-9 w-full cursor-pointer appearance-none rounded-md border border-[#32405e] bg-[#1e273a] px-3 pr-8 text-xs text-white outline-none transition-colors focus:border-[#0066ff]"
              >
                <option value="all">Qualquer</option>
                <option value="active">Ativo</option>
                <option value="paused">Pausado</option>
                <option value="with_issues">Com Restrições</option>
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-[#9aa8c3]" />
            </div>
          </div>

          {/* Col 3: Período de Visualização */}
          <div>
            <label
              htmlFor="meta-period"
              className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-[#c5d0e4]"
            >
              Período de Visualização
              <span
                title={`Período atual: ${data.filters.from} até ${data.filters.to}`}
                className="inline-flex text-[#9aa8c3]"
              >
                <Info className="size-3" />
              </span>
            </label>
            <div className="relative">
              <select
                id="meta-period"
                value={data.filters.periodo}
                onChange={(e) => updateParams({ periodo: e.target.value })}
                className="h-9 w-full cursor-pointer appearance-none rounded-md border border-[#32405e] bg-[#1e273a] px-3 pr-8 text-xs text-white outline-none transition-colors focus:border-[#0066ff]"
              >
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-[#9aa8c3]" />
            </div>
          </div>

          {/* Col 4: Portfólio Empresarial (BM) */}
          <div>
            <label
              htmlFor="meta-bm"
              className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-[#c5d0e4]"
            >
              Portfólio (BM)
              <span
                title="Selecione a BM para listar suas contas de anúncio ao lado"
                className="inline-flex text-[#9aa8c3]"
              >
                <Info className="size-3" />
              </span>
            </label>
            <div className="relative">
              <select
                id="meta-bm"
                value={effectiveBm}
                disabled={switchingAccount}
                onChange={(e) => void handleBmChange(e.target.value)}
                className="h-9 w-full cursor-pointer appearance-none rounded-md border border-[#32405e] bg-[#1e273a] px-3 pr-8 text-xs text-white outline-none transition-colors focus:border-[#0066ff] disabled:opacity-60"
              >
                <option value="all">Qualquer BM</option>
                {data.options.businesses.map((bm) => (
                  <option key={bm.id} value={bm.id}>
                    {bm.name} ({bm.accountCount})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-[#9aa8c3]" />
            </div>
          </div>

          {/* Col 5: Conta de Anúncio */}
          <div>
            <label
              htmlFor="meta-account"
              className="mb-1.5 block text-[11px] font-medium text-[#c5d0e4]"
            >
              Conta de Anúncio
            </label>
            <div className="relative">
              <select
                id="meta-account"
                value={effectiveConta}
                disabled={switchingAccount}
                onChange={(e) => void handleContaChange(e.target.value)}
                className="h-9 w-full cursor-pointer appearance-none rounded-md border border-[#32405e] bg-[#1e273a] px-3 pr-8 text-xs text-white outline-none transition-colors focus:border-[#0066ff] disabled:opacity-60"
              >
                <option value="all">
                  {effectiveBm !== "all" ? "Todas desta BM" : "Qualquer"}
                </option>
                {visibleAccountsForBm.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.accountId})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-[#9aa8c3]" />
            </div>
          </div>

          {/* Col 5: Produto */}
          <div>
            <label
              htmlFor="meta-product"
              className="mb-1.5 block text-[11px] font-medium text-[#c5d0e4]"
            >
              Produto
            </label>
            <div className="relative">
              <select
                id="meta-product"
                value={data.filters.produto}
                onChange={(e) => updateParams({ produto: e.target.value })}
                className="h-9 w-full cursor-pointer appearance-none rounded-md border border-[#32405e] bg-[#1e273a] px-3 pr-8 text-xs text-white outline-none transition-colors focus:border-[#0066ff]"
              >
                <option value="all">Qualquer</option>
                {data.options.products.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-[#9aa8c3]" />
            </div>
          </div>
        </div>

        {/* Optional custom date range inputs */}
        {data.filters.periodo === "custom" && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="Data inicial"
              value={data.filters.from}
              onChange={(e) =>
                updateParams({ periodo: "custom", from: e.target.value })
              }
              className="h-8 rounded-md border border-[#32405e] bg-[#1e273a] px-2.5 text-xs text-white outline-none focus:border-[#0066ff]"
            />
            <span className="text-xs text-[#9aa8c3]">até</span>
            <input
              type="date"
              aria-label="Data final"
              value={data.filters.to}
              onChange={(e) =>
                updateParams({ periodo: "custom", to: e.target.value })
              }
              className="h-8 rounded-md border border-[#32405e] bg-[#1e273a] px-2.5 text-xs text-white outline-none focus:border-[#0066ff]"
            />
          </div>
        )}
      </div>

      {/* 5. UTMfy Data Table (Sticky left 3 columns + dynamic horizontal columns + summary footer) */}
      <div className="overflow-hidden rounded-lg border border-[#2a3650] bg-[#1e273a]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs text-[#e5ecf6]">
            <thead>
              <tr className="border-b border-[#2e3b56] bg-[#2a3449] text-[10px] font-semibold tracking-wider text-[#d5deed] uppercase">
                <th className="sticky left-0 z-20 h-10 w-11 bg-[#2a3449] px-3 text-center">
                  <input
                    type="checkbox"
                    aria-label="Selecionar todos"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    className="size-3.5 cursor-pointer rounded border-[#475878] bg-[#1b2335] accent-[#0066ff]"
                  />
                </th>
                <th className="sticky left-11 z-20 h-10 w-[78px] bg-[#2a3449] px-2 text-center whitespace-nowrap">
                  STATUS
                </th>
                <th className="sticky left-[122px] z-20 h-10 min-w-[200px] max-w-[250px] border-r border-[#33415f] bg-[#2a3449] px-3 text-center whitespace-nowrap">
                  {entityLabels.headerLabel}
                </th>
                {visibleColumns.map((colId) => {
                  const def = META_COLUMNS_MAP.get(colId);
                  if (!def) return null;
                  return (
                    <th
                      key={colId}
                      style={{ minWidth: def.minWidth ?? 100 }}
                      className={cn(
                        "h-10 px-3 whitespace-nowrap",
                        def.align === "left"
                          ? "text-left"
                          : def.align === "center"
                            ? "text-center"
                            : "text-right",
                      )}
                    >
                      <span className="inline-flex items-center gap-1">
                        {def.header}
                        {def.tooltip && (
                          <span
                            title={def.tooltip}
                            className="inline-flex text-[#94a3be]"
                          >
                            <Info className="size-3" />
                          </span>
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-[#29354d]">
              {displayedRows.map((row) => {
                const isSelected = selectedCurrent.includes(row.id);
                return (
                  <tr
                    key={row.id}
                    className={cn(
                      "group transition-colors hover:bg-[#243049]",
                      isSelected ? "bg-[#223254]" : "bg-[#1e273a]",
                    )}
                  >
                    <td
                      className={cn(
                        "sticky left-0 z-10 w-11 px-3 py-3 text-center transition-colors group-hover:bg-[#243049]",
                        isSelected ? "bg-[#223254]" : "bg-[#1e273a]",
                      )}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${row.name}`}
                        checked={isSelected}
                        onChange={() => toggleRowSelection(row.id)}
                        className="size-3.5 cursor-pointer rounded border-[#475878] bg-[#1b2335] accent-[#0066ff]"
                      />
                    </td>
                    <td
                      className={cn(
                        "sticky left-11 z-10 w-[78px] px-2 py-3 text-center transition-colors group-hover:bg-[#243049]",
                        isSelected ? "bg-[#223254]" : "bg-[#1e273a]",
                      )}
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        <Switch
                          label={`Ativar/pausar ${row.name}`}
                          checked={row.status === "active"}
                          onCheckedChange={(checked) =>
                            void onToggleStatus(row, checked)
                          }
                          tone="primary"
                        />
                        {row.status === "with_issues" && (
                          <span
                            title={row.statusLabelPtBr}
                            className="size-2 shrink-0 rounded-full bg-[#f59e0b]"
                          />
                        )}
                      </div>
                    </td>
                    <td
                      className={cn(
                        "sticky left-[122px] z-10 min-w-[200px] max-w-[250px] border-r border-[#2b3852] px-3 py-3 text-center transition-colors group-hover:bg-[#243049]",
                        isSelected ? "bg-[#223254]" : "bg-[#1e273a]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => drillDown(row)}
                        title={
                          tab === "ads"
                            ? `${row.name} (ID ${row.externalId})`
                            : `Abrir detalhes de ${row.name}`
                        }
                        className={cn(
                          "inline-flex max-w-full items-center justify-center gap-2 text-center",
                          tab !== "ads" && "cursor-pointer hover:text-[#60a5fa]",
                        )}
                      >
                        {tab === "ads" && row.thumbnailUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={row.thumbnailUrl}
                            alt=""
                            className="size-7 shrink-0 rounded object-cover"
                          />
                        )}
                        <span className="line-clamp-2 text-xs font-medium text-[#e6edf8]">
                          {row.name}
                        </span>
                      </button>
                    </td>

                    {visibleColumns.map((colId) => {
                      const def = META_COLUMNS_MAP.get(colId);
                      if (!def) return null;
                      return (
                        <td
                          key={colId}
                          className={cn(
                            "metric px-3 py-3 whitespace-nowrap",
                            def.align === "left"
                              ? "text-left"
                              : def.align === "center"
                                ? "text-center"
                                : "text-right",
                          )}
                        >
                          {renderCell(row, colId)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}

              {displayedRows.length === 0 && (
                <tr>
                  <td
                    colSpan={3 + visibleColumns.length}
                    className="px-6 py-12 text-center"
                  >
                    <p className="text-sm font-medium text-white">
                      Nenhum item encontrado em {entityLabels.plural.toLowerCase()}
                    </p>
                    <p className="mx-auto mt-1 max-w-md text-xs text-[#9aa8c3]">
                      Clique em <strong>Atualizar</strong> para sincronizar com a Meta Ads ou confira em{" "}
                      <Link
                        href="/integracoes?step=3"
                        className="text-[#60a5fa] underline underline-offset-2"
                      >
                        Integrações → Etapa 3
                      </Link>{" "}
                      se a conta correta do Portfólio Empresarial está selecionada.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>

            {displayedRows.length > 0 && (
              <tfoot>
                <tr className="border-t border-[#32415f] bg-[#2a3449] text-xs font-semibold text-white">
                  <td className="sticky left-0 z-10 h-11 w-11 bg-[#2a3449] px-3 text-center text-[#dce4f3]">
                    N/A
                  </td>
                  <td className="sticky left-11 z-10 h-11 w-[78px] bg-[#2a3449] px-2 text-center text-[#dce4f3]">
                    N/A
                  </td>
                  <td className="sticky left-[122px] z-10 h-11 min-w-[200px] max-w-[250px] border-r border-[#33415f] bg-[#2a3449] px-3 text-center whitespace-nowrap">
                    {displayedRows.length}{" "}
                    {displayedRows.length === 1
                      ? entityLabels.singular
                      : entityLabels.plural}
                  </td>
                  {visibleColumns.map((colId) => {
                    const def = META_COLUMNS_MAP.get(colId);
                    if (!def) return null;
                    return (
                      <td
                        key={colId}
                        className={cn(
                          "metric h-11 px-3 whitespace-nowrap",
                          def.align === "left"
                            ? "text-left"
                            : def.align === "center"
                              ? "text-center"
                              : "text-right",
                        )}
                      >
                        {renderFooterCell(colId)}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      </div>

      {/* Modals */}
      <MetaColumnsModal
        open={columnsModalOpen}
        level={tab}
        selected={visibleColumns}
        onClose={() => setColumnsModalOpen(false)}
        onSave={handleSaveColumns}
      />
      <MetaAdvancedModal
        open={advancedModalOpen}
        value={advancedSettings}
        onClose={() => setAdvancedModalOpen(false)}
        onSave={handleSaveAdvanced}
      />
    </div>
  );
}
