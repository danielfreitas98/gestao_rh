import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { Button } from "@/components/ui/button";
import { listSchedules } from "@/modules/schedules/data/schedules";
import { loadWorkspace } from "@/modules/companies/data/workspace";

export const dynamic = "force-dynamic";

export default async function SchedulesPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível ler as escalas.</p>;
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Escalas</h1>
        {workspace.memberships.length > 0 ? (
          <OrganizationPicker memberships={workspace.memberships} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Cadastre a empresa antes de montar escalas. <Link href="/empresa">Abrir empresa</Link>
          </p>
        )}
      </div>
    );
  }

  const listed = await listSchedules(workspace.supabase, workspace.organization.id);
  if (listed.missing) {
    return <p className="text-sm">Aplique a migration de escalas no Supabase antes de continuar.</p>;
  }
  if (listed.failed) return <p className="text-sm">Não foi possível ler as escalas.</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Escalas</h1>
          <p className="mt-1 text-sm text-muted-foreground">{listed.items.length} escalas nesta empresa.</p>
        </div>
        {workspace.permissions.editScheduleDraft ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/escalas/nova">Nova escala</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/escalas/automatica">Escala automática</Link>
            </Button>
          </div>
        ) : null}
      </div>
      {listed.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma escala ainda.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {listed.items.map((item) => (
            <li key={item.id}>
              <Link href={`/escalas/${item.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/60">
                <span>
                  <span className="block text-sm font-medium">{item.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {item.patternLabel} · {item.establishmentName}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground">
                  {item.statusLabel} · {item.periodLabel}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
