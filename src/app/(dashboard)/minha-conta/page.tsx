"use client";

import { LogOut, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/layout/user-menu";
import { useUser } from "@/components/providers/user-provider";
import { signOut } from "@/app/actions/auth";

export default function MinhaContaPage() {
  const user = useUser();

  return (
    <>
      <PageHeader title="Minha conta" description="Informações do seu perfil e segurança de acesso." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Perfil" />
          <div className="space-y-5 p-5">
            <div className="flex items-center gap-4">
              <Avatar user={user} size={56} />
              <div>
                <p className="text-base font-semibold text-fg">{user.name}</p>
                <p className="text-sm text-muted">{user.email}</p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="acc-name" className="label">Nome</label>
                <input id="acc-name" defaultValue={user.name} className="input" readOnly />
              </div>
              <div>
                <label htmlFor="acc-email" className="label">E-mail</label>
                <input id="acc-email" defaultValue={user.email} className="input" readOnly />
              </div>
              <div>
                <label htmlFor="acc-tz" className="label">Fuso horário padrão</label>
                <input id="acc-tz" defaultValue="America/Sao_Paulo (GMT-3)" className="input" readOnly />
              </div>
              <div>
                <label htmlFor="acc-currency" className="label">Moeda padrão</label>
                <input id="acc-currency" defaultValue="BRL (R$)" className="input" readOnly />
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Sessão e segurança" />
          <div className="space-y-4 p-5">
            <div className="flex items-start gap-3 rounded-lg border border-line bg-elevated/50 p-3.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-positive" />
              <div className="text-xs leading-relaxed text-muted">
                Autenticação protegida via <span className="text-fg">Supabase Auth</span>.
              </div>
            </div>
            <form action={signOut}>
              <Button type="submit" variant="danger" className="w-full">
                <LogOut /> Sair da conta
              </Button>
            </form>
          </div>
        </Card>
      </div>
    </>
  );
}
