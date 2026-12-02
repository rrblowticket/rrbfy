import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { UserMenu, UserMenuSkeleton } from "@/components/layout/user-menu";
import { UserProvider } from "@/components/providers/user-provider";
import { getCurrentUser } from "@/lib/auth";

/** Resolves the user inside a Suspense boundary (Cache Components pattern). */
async function HeaderUser() {
  const user = await getCurrentUser();
  return <UserMenu user={user} />;
}

/**
 * Server-side auth gate: pages only render for a verified Supabase user.
 * The proxy already redirects anonymous visitors; this is defense in depth.
 */
async function AuthGate({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return <UserProvider user={user}>{children}</UserProvider>;
}

function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Carregando">
      <div className="h-8 w-48 rounded-lg bg-elevated" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl border border-line bg-surface" />
        ))}
      </div>
      <div className="h-80 rounded-xl border border-line bg-surface" />
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell
      userSlot={
        <Suspense fallback={<UserMenuSkeleton />}>
          <HeaderUser />
        </Suspense>
      }
    >
      <Suspense fallback={<PageSkeleton />}>
        <AuthGate>{children}</AuthGate>
      </Suspense>
    </AppShell>
  );
}
