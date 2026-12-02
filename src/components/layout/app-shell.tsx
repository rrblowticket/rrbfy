"use client";

import { useState, type ReactNode } from "react";
import { DashboardProvider } from "@/components/providers/dashboard-provider";
import { Sidebar } from "./sidebar";
import { Header } from "./header";

export function AppShell({
  userSlot,
  children,
}: {
  userSlot: ReactNode;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <DashboardProvider>
      <Sidebar mobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <Header onOpenSidebar={() => setSidebarOpen(true)} userSlot={userSlot} />
      <main className="min-h-dvh pt-16 lg:pl-64">
        <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:py-8">
          {children}
        </div>
      </main>
    </DashboardProvider>
  );
}
