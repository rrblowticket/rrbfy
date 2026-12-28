"use client";

import Link from "next/link";
import { ChevronDown, CircleUser, CreditCard, LogOut } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import type { AppUser } from "@/lib/auth";
import { useDismissable } from "@/hooks/use-dismissable";

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function Avatar({ user, size = 32 }: { user: Pick<AppUser, "name" | "avatarUrl">; size?: number }) {
  return user.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- remote avatar from auth provider
    <img
      src={user.avatarUrl}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover ring-1 ring-line"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-[#1e3a8a] text-xs font-semibold text-white ring-1 ring-white/10"
      style={{ width: size, height: size }}
    >
      {initials(user.name)}
    </span>
  );
}

export function UserMenu({ user }: { user: AppUser }) {
  const { open, setOpen, ref } = useDismissable();

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        id="user-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg py-1 pr-1.5 pl-1 transition-colors lg:min-h-0 lg:min-w-0 hover:bg-elevated"
      >
        <Avatar user={user} />
        <span className="hidden max-w-[120px] truncate text-sm font-medium text-fg 2xl:inline">
          {user.name}
        </span>
        <ChevronDown className="hidden size-3.5 text-muted lg:block" />
      </button>

      {open && (
        <div
          role="menu"
          className="fixed inset-x-3 top-[4rem] z-50 lg:absolute lg:inset-x-auto lg:top-12 lg:right-0 lg:w-64 animate-pop-in rounded-xl border border-line bg-surface p-1.5 shadow-2xl shadow-black/50"
        >
          <div className="flex items-center gap-3 px-2.5 py-2.5">
            <Avatar user={user} size={36} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{user.name}</p>
              <p className="truncate text-xs text-muted">{user.email}</p>
            </div>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link
            href="/minha-conta"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <CircleUser className="size-4" /> Minha conta
          </Link>
          <Link
            href="/assinatura"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <CreditCard className="size-4" /> Assinatura
          </Link>
          <div className="my-1 h-px bg-line" />
          <form action={signOut}>
            <button
              type="submit"
              role="menuitem"
              id="sign-out"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-negative transition-colors hover:bg-negative/10"
            >
              <LogOut className="size-4" /> Sair
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function UserMenuSkeleton() {
  return (
    <div className="flex items-center gap-2 py-1 pl-1">
      <span className="size-8 animate-pulse rounded-full bg-elevated" />
    </div>
  );
}
