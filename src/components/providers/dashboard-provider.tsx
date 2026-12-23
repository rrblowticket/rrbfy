"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { Dashboard } from "@/lib/types/analytics";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const LS_DASHBOARDS = "rrbfy:dashboards";
const LS_CURRENT = "rrbfy:current-dashboard";
export const DASHBOARD_COOKIE = "rrbfy_dashboard";

function readStoredSyncTime(dashboardId: string | null): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(`rrbfy:last-sync:${dashboardId ?? "default"}`);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeStoredSyncTime(dashboardId: string | null, ts: number) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(`rrbfy:last-sync:${dashboardId ?? "default"}`, String(ts));
  } catch {
    /* ignore storage quota errors */
  }
}

function readDashboardCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)rrbfy_dashboard=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function writeDashboardCookie(id: string) {
  if (typeof document === "undefined") return;
  document.cookie = `${DASHBOARD_COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; SameSite=Lax`;
}

type Source = "supabase" | "local";

type DashboardContextValue = {
  dashboards: Dashboard[];
  current: Dashboard | null;
  loading: boolean;
  source: Source;
  selectDashboard: (id: string) => void;
  createDashboard: (name: string) => Promise<Dashboard | null>;
  importDashboards: (names: string[]) => Promise<number>;
  /** Timestamp (ms) of the last data refresh */
  lastUpdated: number | null;
  refreshing: boolean;
  syncMessage: string | null;
  refresh: () => Promise<void>;
  markUpdated: () => void;
  registerCsvExport: (fn: (() => void) | null) => void;
  hasCsvExport: boolean;
  triggerCsvExport: () => void;
};

const DashboardContext = createContext<DashboardContextValue | null>(null);

const DEFAULT_NAME = "Principal";

function makeLocal(name: string, isDefault = false): Dashboard {
  return {
    id: crypto.randomUUID(),
    name,
    isDefault,
    createdAt: new Date().toISOString(),
  };
}

function readLocal(): Dashboard[] {
  try {
    const raw = localStorage.getItem(LS_DASHBOARDS);
    const parsed = raw ? (JSON.parse(raw) as Dashboard[]) : [];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    /* ignore corrupted storage */
  }
  const seed = [makeLocal(DEFAULT_NAME, true)];
  localStorage.setItem(LS_DASHBOARDS, JSON.stringify(seed));
  return seed;
}

type Row = { id: string; name: string; is_default: boolean; created_at: string };
const fromRow = (r: Row): Dashboard => ({
  id: r.id,
  name: r.name,
  isDefault: r.is_default,
  createdAt: r.created_at,
});

/**
 * Loads dashboards from Supabase (`public.dashboards`, RLS per user).
 * Falls back to localStorage when the table is not migrated yet, so the UI
 * always works. There is no limit on the number of dashboards.
 */
async function loadDashboards(): Promise<{ list: Dashboard[]; source: Source }> {
  if (isSupabaseConfigured) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("dashboards")
      .select("id,name,is_default,created_at")
      .order("created_at", { ascending: true });

    if (!error && data) {
      if (data.length > 0) return { list: (data as Row[]).map(fromRow), source: "supabase" };
      const { data: created, error: insertError } = await supabase
        .from("dashboards")
        .insert({ name: DEFAULT_NAME, is_default: true })
        .select("id,name,is_default,created_at")
        .single();
      if (!insertError && created) return { list: [fromRow(created as Row)], source: "supabase" };
    }
  }
  return { list: readLocal(), source: "local" };
}

// "now" ticking store — keeps relative times fresh without hydration mismatch.
function subscribeMinute(cb: () => void) {
  const id = setInterval(cb, 30_000);
  return () => clearInterval(id);
}
const getNow = () => Math.floor(Date.now() / 30_000) * 30_000;
const getServerNow = () => null;

export function useNow() {
  return useSyncExternalStore(subscribeMinute, getNow, getServerNow);
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [source, setSource] = useState<Source>("local");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [csvExporter, setCsvExporter] = useState<(() => void) | null>(null);
  const syncInFlightRef = useRef(false);

  const runSyncForDashboard = useCallback(
    async (targetDashboardId: string | null) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setRefreshing(true);
      setSyncMessage(null);
      try {
        const res = await fetch("/api/meta/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dashboardId: targetDashboardId }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          syncedAccounts?: number;
          syncedRows?: number;
          activeAdsCount?: number;
          accountNames?: string[];
          hotmartConnected?: boolean;
          hotmartSynced?: number;
          hotmartError?: string | null;
          error?: string;
          errors?: string[];
        };
        if (!res.ok) {
          setSyncMessage(json.error ?? "Erro ao sincronizar dados.");
        } else if (json.errors?.length) {
          setSyncMessage(json.errors[0]);
        } else if (json.hotmartError) {
          setSyncMessage(`Aviso Hotmart: ${json.hotmartError}`);
        } else {
          const metaCount = Number(json.syncedRows ?? 0);
          const hotmartCount = Number(json.hotmartSynced ?? 0);
          const syncedAccounts = Number(json.syncedAccounts ?? 0);
          const activeAdsCount = Number(json.activeAdsCount ?? 0);
          const accountLabel = json.accountNames?.filter(Boolean).join(", ");
          const parts: string[] = [];
          if (metaCount > 0) {
            parts.push(`${metaCount} linha(s) Meta`);
          } else if (syncedAccounts > 0) {
            parts.push(
              activeAdsCount > 0
                ? `${accountLabel || "Conta Meta"}: ${activeAdsCount} anúncio(s) ativo(s) (sem gasto no período)`
                : `${accountLabel || "Conta Meta"}: 0 anúncios ativos no momento`,
            );
          }
          if (json.hotmartConnected && hotmartCount > 0) {
            parts.push(`${hotmartCount} pedido(s) Hotmart`);
          }
          if (parts.length > 0) {
            setSyncMessage(`${parts.join(" · ")}${metaCount > 0 || hotmartCount > 0 ? " sincronizado(s)." : "."}`);
          }
        }
      } catch {
        setSyncMessage("Falha de conexão ao sincronizar.");
      } finally {
        const nowTs = Date.now();
        writeStoredSyncTime(targetDashboardId, nowTs);
        setLastUpdated(nowTs);
        router.refresh();
        setRefreshing(false);
        syncInFlightRef.current = false;
      }
    },
    [router],
  );

  useEffect(() => {
    let cancelled = false;
    loadDashboards().then(({ list, source }) => {
      if (cancelled) return;
      const saved = localStorage.getItem(LS_CURRENT);
      const fromCookie = readDashboardCookie();
      const initial =
        list.find((d) => d.id === saved) ??
        list.find((d) => d.id === fromCookie) ??
        list.find((d) => d.isDefault) ??
        list[0];
      const resolvedId = initial?.id ?? null;
      setDashboards(list);
      setSource(source);
      setCurrentId(resolvedId);
      if (resolvedId) {
        localStorage.setItem(LS_CURRENT, resolvedId);
        writeDashboardCookie(resolvedId);
        if (fromCookie !== resolvedId) {
          router.refresh();
        }
      }
      const storedTs = readStoredSyncTime(resolvedId);
      setLastUpdated(storedTs);
      setLoading(false);
      if (!storedTs || Date.now() - storedTs > 90_000) {
        void runSyncForDashboard(resolvedId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [router, runSyncForDashboard]);

  useEffect(() => {
    if (loading || !currentId) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        void runSyncForDashboard(currentId);
      }
    }, 120_000);
    return () => clearInterval(id);
  }, [loading, currentId, runSyncForDashboard]);

  const selectDashboard = useCallback(
    (id: string) => {
      setCurrentId(id);
      localStorage.setItem(LS_CURRENT, id);
      writeDashboardCookie(id);
      const storedTs = readStoredSyncTime(id);
      setLastUpdated(storedTs);
      router.refresh();
      if (!storedTs || Date.now() - storedTs > 90_000) {
        void runSyncForDashboard(id);
      }
    },
    [router, runSyncForDashboard],
  );

  const persistLocal = (list: Dashboard[]) =>
    localStorage.setItem(LS_DASHBOARDS, JSON.stringify(list));

  const insertMany = useCallback(
    async (names: string[]): Promise<Dashboard[]> => {
      const clean = names.map((n) => n.trim()).filter(Boolean);
      if (clean.length === 0) return [];

      if (source === "supabase") {
        const supabase = createClient();
        const { data, error } = await supabase
          .from("dashboards")
          .insert(clean.map((name) => ({ name })))
          .select("id,name,is_default,created_at");
        if (error || !data) return [];
        const created = (data as Row[]).map(fromRow);
        setDashboards((prev) => [...prev, ...created]);
        return created;
      }

      const created = clean.map((n) => makeLocal(n));
      setDashboards((prev) => {
        const next = [...prev, ...created];
        persistLocal(next);
        return next;
      });
      return created;
    },
    [source],
  );

  const createDashboard = useCallback(
    async (name: string) => {
      const [created] = await insertMany([name]);
      if (created) selectDashboard(created.id);
      return created ?? null;
    },
    [insertMany, selectDashboard],
  );

  const importDashboards = useCallback(
    async (names: string[]) => (await insertMany(names)).length,
    [insertMany],
  );

  const markUpdated = useCallback(() => {
    const nowTs = Date.now();
    writeStoredSyncTime(currentId, nowTs);
    setLastUpdated(nowTs);
    router.refresh();
  }, [currentId, router]);

  const refresh = useCallback(
    () => runSyncForDashboard(currentId),
    [currentId, runSyncForDashboard],
  );

  const registerCsvExport = useCallback((fn: (() => void) | null) => {
    setCsvExporter(() => fn);
  }, []);

  const triggerCsvExport = useCallback(() => {
    csvExporter?.();
  }, [csvExporter]);

  const value = useMemo<DashboardContextValue>(
    () => ({
      dashboards,
      current: dashboards.find((d) => d.id === currentId) ?? null,
      loading,
      source,
      selectDashboard,
      createDashboard,
      importDashboards,
      lastUpdated,
      refreshing,
      syncMessage,
      refresh,
      markUpdated,
      registerCsvExport,
      hasCsvExport: Boolean(csvExporter),
      triggerCsvExport,
    }),
    [
      dashboards,
      currentId,
      loading,
      source,
      selectDashboard,
      createDashboard,
      importDashboards,
      lastUpdated,
      refreshing,
      syncMessage,
      refresh,
      markUpdated,
      registerCsvExport,
      csvExporter,
      triggerCsvExport,
    ],
  );

  return <DashboardContext value={value}>{children}</DashboardContext>;
}

export function useDashboards() {
  const ctx = use(DashboardContext);
  if (!ctx) throw new Error("useDashboards must be used within DashboardProvider");
  return ctx;
}
