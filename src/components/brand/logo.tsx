import { cn } from "@/lib/utils";

/** rrbfy brand mark: ascending bars inside a rounded tile (traffic → revenue). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-8 shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rrbfy-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563EB" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#rrbfy-tile)" />
      <rect x="8" y="17" width="4" height="7" rx="1.5" fill="#F9FAFB" fillOpacity="0.55" />
      <rect x="14" y="12" width="4" height="12" rx="1.5" fill="#F9FAFB" fillOpacity="0.8" />
      <rect x="20" y="8" width="4" height="16" rx="1.5" fill="#21FFA2" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight text-fg">
        rrbfy
      </span>
    </span>
  );
}
