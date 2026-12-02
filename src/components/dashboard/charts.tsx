import { formatCompactCurrency } from "@/lib/utils";

/**
 * Lightweight SVG area/line chart (no chart lib dependency).
 * Renders axes and gridlines even with zero data so the layout is final.
 */
export function TrendChart({
  series,
  labels,
  height = 240,
}: {
  series: { name: string; color: string; values: number[] }[];
  labels: string[];
  height?: number;
}) {
  const W = 800;
  const H = height;
  const pad = { t: 12, r: 12, b: 26, l: 56 };
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = 4;
  const x = (i: number) =>
    pad.l + (i * (W - pad.l - pad.r)) / Math.max(labels.length - 1, 1);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);

  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Gráfico: ${series.map((s) => s.name).join(", ")}`}
      >
        {Array.from({ length: ticks + 1 }).map((_, i) => {
          const v = (max / ticks) * i;
          const yy = y(v);
          return (
            <g key={i}>
              <line x1={pad.l} x2={W - pad.r} y1={yy} y2={yy} stroke="#2A3441" strokeDasharray={i === 0 ? undefined : "3 4"} />
              <text x={pad.l - 10} y={yy + 4} textAnchor="end" className="metric fill-muted text-[11px]">
                {max === 1 && i > 0 ? "" : formatCompactCurrency(v)}
              </text>
            </g>
          );
        })}
        {labels.map((l, i) =>
          i % Math.ceil(labels.length / 8) === 0 ? (
            <text key={l + i} x={x(i)} y={H - 6} textAnchor="middle" className="metric fill-muted text-[11px]">
              {l}
            </text>
          ) : null,
        )}
        {series.map((s) => {
          const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
          const area = `${x(0)},${y(0)} ${pts} ${x(s.values.length - 1)},${y(0)}`;
          return (
            <g key={s.name}>
              <defs>
                <linearGradient id={`grad-${s.name}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={s.color} stopOpacity="0.25" />
                  <stop offset="1" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              </defs>
              <polygon points={area} fill={`url(#grad-${s.name})`} />
              <polyline points={pts} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            </g>
          );
        })}
      </svg>
      <div className="mt-3 flex flex-wrap gap-4 px-1">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5 text-xs text-muted">
            <span className="size-2 rounded-full" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Donut chart; shows an empty ring when total is zero. */
export function Donut({
  data,
  centerLabel,
  centerValue,
}: {
  data: { label: string; value: number; color: string }[];
  centerLabel: string;
  centerValue: string;
}) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const R = 42;
  const C = 2 * Math.PI * R;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative size-36 shrink-0">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90">
          <circle cx="50" cy="50" r={R} fill="none" stroke="#1F2937" strokeWidth="10" />
          {total > 0 &&
            data.map((d) => {
              const len = (d.value / total) * C;
              const el = (
                <circle
                  key={d.label}
                  cx="50"
                  cy="50"
                  r={R}
                  fill="none"
                  stroke={d.color}
                  strokeWidth="10"
                  strokeDasharray={`${len} ${C - len}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="metric text-lg font-semibold text-fg">{centerValue}</p>
            <p className="text-[11px] text-muted">{centerLabel}</p>
          </div>
        </div>
      </div>
      <ul className="w-full space-y-2.5">
        {data.map((d) => (
          <li key={d.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 text-muted">
              <span className="size-2.5 rounded-sm" style={{ background: d.color }} />
              {d.label}
            </span>
            <span className="metric font-medium text-fg">
              {total > 0 ? `${((d.value / total) * 100).toFixed(1).replace(".", ",")}%` : "0,0%"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
