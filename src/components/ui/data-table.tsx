import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Column<T> = {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  /** Numeric columns get tabular-nums */
  numeric?: boolean;
  className?: string;
  render?: (row: T) => ReactNode;
};

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  empty,
  footer,
  minWidth = 880,
}: {
  columns: Column<T>[];
  rows: T[];
  empty?: ReactNode;
  footer?: ReactNode;
  minWidth?: number;
}) {
  const alignClass = (a?: Column<T>["align"]) =>
    a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left";

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" style={{ minWidth }}>
        <thead>
          <tr className="bg-elevated">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn(
                  "h-10 border-b border-line px-4 text-[11px] font-semibold tracking-wide whitespace-nowrap text-muted uppercase first:pl-5 last:pr-5",
                  alignClass(c.align ?? (c.numeric ? "right" : "left")),
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>{empty}</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-line/70 transition-colors hover:bg-elevated/40"
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      "h-12 px-4 whitespace-nowrap first:pl-5 last:pr-5",
                      alignClass(c.align ?? (c.numeric ? "right" : "left")),
                      c.numeric && "metric",
                      c.className,
                    )}
                  >
                    {c.render
                      ? c.render(row)
                      : String((row as Record<string, unknown>)[c.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}
