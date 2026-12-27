import {
  Activity,
  Bell,
  BrainCircuit,
  CircleUser,
  Clapperboard,
  CreditCard,
  FileChartColumn,
  Gift,
  Infinity as InfinityIcon,
  LayoutDashboard,
  Link2,
  Music2,
  Newspaper,
  Percent,
  Plug,
  Receipt,
  Search,
  Settings2,
  ShoppingCart,
  Stethoscope,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Optional highlight badge shown in the sidebar */
  badge?: string;
};

export type NavSection = { title?: string; items: NavItem[] };

/** Sidebar navigation — order and labels match the product spec exactly. */
export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { label: "Resumo", href: "/resumo", icon: LayoutDashboard },
      { label: "Diagnóstico", href: "/diagnostico", icon: Stethoscope },
      { label: "Inteligência de Campanhas", href: "/inteligencia", icon: BrainCircuit },
    ],
  },
  {
    title: "Plataformas",
    items: [
      { label: "Meta", href: "/meta", icon: InfinityIcon },
      { label: "Google", href: "/google", icon: Search },
      { label: "Kwai", href: "/kwai", icon: Clapperboard },
      { label: "TikTok", href: "/tiktok", icon: Music2 },
      { label: "Taboola", href: "/taboola", icon: Newspaper },
    ],
  },
  {
    title: "Rastreamento",
    items: [
      { label: "UTMs", href: "/utms", icon: Link2 },
      { label: "Integrações", href: "/integracoes", icon: Plug },
      { label: "Regras", href: "/regras", icon: Workflow },
    ],
  },
  {
    title: "Financeiro",
    items: [
      { label: "Taxas", href: "/taxas", icon: Percent },
      { label: "Despesas", href: "/despesas", icon: Receipt },
      { label: "Relatórios", href: "/relatorios", icon: FileChartColumn },
      { label: "Pedidos", href: "/pedidos", icon: ShoppingCart },
      { label: "Eventos", href: "/eventos", icon: Activity },
    ],
  },
  {
    title: "Conta",
    items: [
      { label: "Notificações", href: "/notificacoes", icon: Bell },
      { label: "Assinatura", href: "/assinatura", icon: CreditCard },
      { label: "Minha conta", href: "/minha-conta", icon: CircleUser },
      { label: "Avançado", href: "/avancado", icon: Settings2 },
      { label: "Indique e Ganhe 10%", href: "/indique", icon: Gift, badge: "10%" },
    ],
  },
];
