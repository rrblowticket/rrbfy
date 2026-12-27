"use client";

import { useEffect, useState, type ReactNode } from "react";
import { DashboardProvider } from "@/components/providers/dashboard-provider";
import { useUiPreferences } from "@/lib/ui-preferences";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { MobileBottomNav } from "./mobile-bottom-nav";

export function AppShell({
  userSlot,
  children,
}: {
  userSlot: ReactNode;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { theme, accent, valuesHidden } = useUiPreferences();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = accent;
    root.dataset.valuesHidden = String(valuesHidden);
  }, [theme, accent, valuesHidden]);

  return (
    <DashboardProvider>
      <Sidebar mobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <Header userSlot={userSlot} />
      <main className="min-h-dvh min-w-0 pt-16 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-64">
        <div className="mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-6 sm:py-6 lg:py-8">
          {children}
        </div>
      </main>
      <MobileBottomNav onOpenSidebar={() => setSidebarOpen(true)} />
    </DashboardProvider>
  );
}
