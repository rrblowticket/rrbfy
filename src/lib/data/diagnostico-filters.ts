import type {
  AdStatusFilter,
  AttributionViewMode,
  DiagnosticExperienceMode,
  DiagnosticoMainTab,
  PeriodPreset,
} from "@/lib/diagnostico/types";

export const SAO_PAULO_TZ = "America/Sao_Paulo";

export type DiagnosticoFilters = {
  preset: PeriodPreset;
  from: string;
  to: string;
  conta: string;
  view: AttributionViewMode;
  mode: DiagnosticExperienceMode;
  perfil: string;
  tab: DiagnosticoMainTab;
  campanha: string;
  conjunto: string;
  anuncio: string;
  status: AdStatusFilter;
  plataforma: string;
  posicionamento: string;
  rodada: string;
};

export function formatDateInTZ(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function resolveDiagnosticoFilters(
  raw: Record<string, string | string[] | undefined>,
): DiagnosticoFilters {
  const pick = (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const today = formatDateInTZ(new Date());
  const rawPreset = pick("preset") ?? "last_7_delivery_days";
  const allowedPresets: PeriodPreset[] = [
    "today",
    "yesterday",
    "last_3_delivery_days",
    "last_7_delivery_days",
    "last_30d",
    "since_test_start",
    "last_active_period",
    "custom",
  ];
  const preset: PeriodPreset = allowedPresets.includes(rawPreset as PeriodPreset)
    ? (rawPreset as PeriodPreset)
    : "last_7_delivery_days";

  const rawFrom = pick("from");
  const rawTo = pick("to");
  const from =
    rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : addDays(today, -6);
  const to =
    rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : today;

  const rawView = pick("view") ?? "exact_utm";
  const allowedViews: AttributionViewMode[] = [
    "exact_utm",
    "fallback_commercial",
    "meta_pixel",
  ];
  const view: AttributionViewMode = allowedViews.includes(rawView as AttributionViewMode)
    ? (rawView as AttributionViewMode)
    : "exact_utm";

  const rawMode = pick("mode") ?? "simples";
  const mode: DiagnosticExperienceMode = rawMode === "avancado" ? "avancado" : "simples";

  const rawTab = pick("tab");
  const allowedTabs: DiagnosticoMainTab[] = ["diagnostico", "historico", "avancado"];
  const tab: DiagnosticoMainTab =
    rawTab && allowedTabs.includes(rawTab as DiagnosticoMainTab)
      ? (rawTab as DiagnosticoMainTab)
      : mode === "avancado"
        ? "avancado"
        : "diagnostico";

  const rawStatus = pick("status") ?? "active";
  const normalizedRawStatus = rawStatus === "with_paused" ? "all_non_archived" : rawStatus;
  const allowedStatuses: AdStatusFilter[] = [
    "active",
    "all_non_archived",
    "paused",
    "with_archived",
  ];
  const status: AdStatusFilter = allowedStatuses.includes(normalizedRawStatus as AdStatusFilter)
    ? (normalizedRawStatus as AdStatusFilter)
    : "active";

  return {
    preset,
    from: from <= to ? from : to,
    to: from <= to ? to : from,
    conta: pick("conta") ?? "all",
    view,
    mode,
    perfil: pick("perfil") ?? "default",
    tab,
    campanha: pick("campanha") ?? "all",
    conjunto: pick("conjunto") ?? "all",
    anuncio: pick("anuncio") ?? "all",
    status,
    plataforma: pick("plataforma") ?? "all",
    posicionamento: pick("posicionamento") ?? "all",
    rodada: pick("rodada") ?? "auto",
  };
}
