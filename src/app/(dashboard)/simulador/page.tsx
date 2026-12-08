import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { Button } from "@/components/ui/button";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { listScenarios } from "@/modules/simulations/data/simulations";

export const dynamic = "force-dynamic";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function SimulationsPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível ler os cenários.</p>;
  if (!workspace.organization) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Simulador</h1>
        {workspace.memberships.length > 0 ? <OrganizationPicker memberships={workspace.memberships} /> : <p className="text-sm">Cadastre a empresa antes de simular.</p>}
      </div>
    );
  }

  const listed = await listScenarios(workspace.supabase, workspace.organization.id);
  if (listed.missing) return <p className="text-sm">Aplique a migration do simulador no Supabase antes de continuar.</p>;
  if (listed.failed) return <p className="text-sm">Não foi possível ler os cenários.</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Simulador</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            O cenário fica salvo para comparação. A escala publicada não é alterada.
          </p>
        </div>
        {workspace.permissions?.runSimulation ? (
          <Button asChild>
            <Link href="/simulador/nova">Nova simulação</Link>
          </Button>
        ) : null}
      </div>
      {listed.scenarios.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum cenário ainda.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {listed.scenarios.map((scenario) => (
            <li key={scenario.id}>
              <Link href={`/simulador/${scenario.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/60">
                <span>
                  <span className="block text-sm font-medium">{scenario.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {scenario.scheduleName}
                    {scenario.versionNumber ? ` · versão ${scenario.versionNumber}` : ""}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground">
                  {scenario.covered != null && scenario.slots != null ? `${scenario.covered}/${scenario.slots} cobertos` : "—"}
                  {" · "}
                  {scenario.costCents == null ? "sem custo" : money.format(scenario.costCents / 100)}
                  {" · "}
                  {when.format(new Date(scenario.createdAt))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
