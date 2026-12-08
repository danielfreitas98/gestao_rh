"use client";

import { Building2, Calculator, CalendarOff, CalendarRange, ClipboardList, Clock, FileSpreadsheet, FileUp, LayoutDashboard, PanelLeft, ShieldCheck, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const sidebarEvent = "gestao-rh-sidebar";

function subscribeSidebar(onStoreChange: () => void) {
  window.addEventListener(sidebarEvent, onStoreChange);
  return () => window.removeEventListener(sidebarEvent, onStoreChange);
}

function readCollapsed() {
  return window.localStorage.getItem("gestao-rh-sidebar") === "collapsed";
}

const items = [
  { href: "/dashboard", label: "Início", icon: LayoutDashboard },
  { href: "/empresa", label: "Empresa", icon: Building2 },
  { href: "/funcionarios", label: "Funcionários", icon: Users },
  { href: "/escalas", label: "Escalas", icon: CalendarRange },
  { href: "/conformidade", label: "Conformidade", icon: ShieldCheck },
  { href: "/simulador", label: "Simulador", icon: Calculator },
  { href: "/ausencias", label: "Ausências", icon: CalendarOff },
  { href: "/ponto", label: "Ponto", icon: Clock },
  { href: "/frequencia", label: "Frequência", icon: ClipboardList },
  { href: "/relatorios", label: "Relatórios", icon: FileSpreadsheet },
  { href: "/funcionarios/importar", label: "Importação", icon: FileUp },
  { href: "/configuracoes", label: "Configurações", icon: UserRound },
];

export function Sidebar() {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(subscribeSidebar, readCollapsed, () => false);

  function toggle() {
    window.localStorage.setItem("gestao-rh-sidebar", collapsed ? "open" : "collapsed");
    window.dispatchEvent(new Event(sidebarEvent));
  }

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col bg-sidebar text-sidebar-foreground",
        collapsed ? "w-16" : "w-60",
      )}
    >
      <div className={cn("flex h-14 items-center border-b border-sidebar-border", collapsed ? "justify-center" : "justify-between px-3")}>
        {collapsed ? null : <span className="px-2 text-sm font-medium">Jornadas</span>}
        <Button type="button" variant="ghost" size="icon" onClick={toggle} aria-label={collapsed ? "Expandir menu" : "Recolher menu"}>
          <PanelLeft className="size-4" />
        </Button>
      </div>
      <nav className="flex flex-1 flex-col gap-1 p-2" aria-label="Principal">
        {items.map((item) => {
          const active =
            item.href === "/funcionarios"
              ? pathname === "/funcionarios" ||
                (pathname.startsWith("/funcionarios/") && !pathname.startsWith("/funcionarios/importar"))
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              title={item.label}
              className={cn(
                "flex h-9 items-center gap-3 rounded-md px-3 text-sm",
                active ? "bg-white/10" : "hover:bg-white/5",
                collapsed && "justify-center px-0",
              )}
            >
              <Icon className="size-4 shrink-0" />
              {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
