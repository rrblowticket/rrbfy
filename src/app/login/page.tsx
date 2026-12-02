import type { Metadata } from "next";
import { Suspense } from "react";
import { BarChart3, ShieldCheck, Zap } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Entrar",
  description: "Acesse seu painel rrbfy de rastreamento de tráfego pago.",
};

const highlights = [
  { icon: BarChart3, text: "Dashboards, contas e campanhas ilimitados" },
  { icon: Zap, text: "Meta, Google, Kwai, TikTok e Taboola em um só lugar" },
  { icon: ShieldCheck, text: "Atribuição de vendas por UTM e webhook" },
];

export default function LoginPage() {
  return (
    <main className="relative grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden border-r border-line bg-surface lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-32 -top-32 size-[520px] rounded-full bg-primary/15 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 right-0 size-[420px] rounded-full bg-positive/10 blur-3xl"
        />
        <Logo className="relative" />
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight text-fg">
            Saiba exatamente quanto cada real investido em anúncios retorna.
          </h2>
          <ul className="mt-8 space-y-4">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-muted">
                <span className="grid size-8 place-items-center rounded-lg border border-line bg-elevated">
                  <Icon className="size-4 text-positive-bright" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-muted">
          © {2026} rrbfy. Todos os direitos reservados.
        </p>
      </section>

      {/* Form */}
      <section className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm animate-fade-in">
          <Logo className="mb-10 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
          <p className="mt-1.5 text-sm text-muted">
            Use seu e-mail e senha para acessar o painel.
          </p>

          {!isSupabaseConfigured && (
            <div
              role="alert"
              className="mt-6 rounded-lg border border-chart-amber/30 bg-chart-amber/10 p-3 text-xs leading-relaxed text-chart-amber"
            >
              Supabase ainda não está configurado. Adicione{" "}
              <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> e{" "}
              <code className="font-mono">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>{" "}
              ao <code className="font-mono">.env.local</code> ou à Vercel.
            </div>
          )}

          <Suspense fallback={<div className="mt-8 h-64" />}>
            <LoginForm />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
