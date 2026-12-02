"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** Accessible toggle switch. Active state uses the primary color. */
export function Switch({
  id,
  defaultChecked = false,
  checked: controlled,
  onCheckedChange,
  label,
  disabled,
  tone = "primary",
}: {
  id?: string;
  defaultChecked?: boolean;
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  tone?: "primary" | "positive";
}) {
  const [internal, setInternal] = useState(defaultChecked);
  const checked = controlled ?? internal;

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        const next = !checked;
        if (controlled === undefined) setInternal(next);
        onCheckedChange?.(next);
      }}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50",
        checked
          ? tone === "positive"
            ? "border-positive bg-positive"
            : "border-primary bg-primary"
          : "border-line bg-elevated",
      )}
    >
      <span
        className={cn(
          "inline-block size-3.5 rounded-full bg-white shadow transition-transform duration-200",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}
