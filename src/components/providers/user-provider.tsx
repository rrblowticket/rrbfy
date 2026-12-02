"use client";

import { createContext, use, type ReactNode } from "react";
import type { AppUser } from "@/lib/auth";

const UserContext = createContext<AppUser | null>(null);

export function UserProvider({ user, children }: { user: AppUser; children: ReactNode }) {
  return <UserContext value={user}>{children}</UserContext>;
}

/** Current authenticated user (available inside dashboard pages). */
export function useUser() {
  const user = use(UserContext);
  if (!user) throw new Error("useUser must be used within UserProvider");
  return user;
}
