import { formatInteger, formatPercent } from "@/lib/utils";

export type FunnelStage = { label: string; value: number; color: string };

/**
 * Conversion funnel. Bar widths use a fixed visual taper so the shape stays
 * readable when there's no data yet; conversion % comes from real values.
 */
export function Funnel({ stages }: { stages: FunnelStage[] }) {
  return (
    <ol className="space-y-2.5">
      {stages.map((s, i) => {
        const prev = i > 0 ? stages[i - 1].value : null;
        const rate = prev ? (s.value / prev) * 100 : null;
        const width = 100 - i * (55 / Math.max(stages.length - 1, 1));
        return (
          <li key={s.label} className="grid grid-cols-[110px_1fr] items-center gap-3 sm:grid-cols-[140px_1fr]">
            <span className="truncate text-xs text-muted">{s.label}</span>
            <div className="flex items-center gap-3">
              <div className="relative h-8 flex-1">
                <div
                  className="flex h-full items-center rounded-md px-3 transition-[width] duration-500"
                  style={{
                    width: `${width}%`,
                    background: `linear-gradient(90deg, ${s.color}33, ${s.color}14)`,
                    boxShadow: `inset 2px 0 0 ${s.color}`,
                  }}
                >
                  <span className="metric text-sm font-semibold text-fg">
                    {formatInteger(s.value)}
                  </span>
                </div>
              </div>
              <span className="metric w-14 shrink-0 text-right text-xs text-muted">
                {rate === null ? "—" : formatPercent(rate)}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
