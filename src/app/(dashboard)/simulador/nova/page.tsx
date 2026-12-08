import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { SimulationForm } from "@/components/simulations/simulation-form";
import { Select } from "@/components/ui/select";
import { formatIsoDate } from "@/lib/forms/state";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { listScheduleChoices, loadSimulationSource } from "@/modules/simulations/data/simulations";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function NewSimulationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return workspace.status === "ready" && workspace.memberships.length > 0 ? <OrganizationPicker memberships={workspace.memberships} /> : <p className="text-sm">Selecione a empresa antes de simular.</p>;
  }
  if (!workspace.permissions.runSimulation) return <p className="text-sm">Somente administrador e gestor de RH simulam mudanças.</p>;

  const params = await searchParams;
  const versionId = one(params.versao);
  const choices = await listScheduleChoices(workspace.supabase, workspace.organization.id);
  if (choices.missing) return <p className="text-sm">Aplique a migration de escalas no Supabase antes de continuar.</p>;
  if (choices.failed) return <p className="text-sm">Não foi possível ler as escalas.</p>;

  const source = versionId ? await loadSimulationSource(workspace.supabase, workspace.organization.id, versionId) : null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm"><Link href="/simulador">Simulador</Link></p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Nova simulação</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Escolha uma escala, mude horário, intervalo, quantidade de pessoas ou uma contratação. O resultado usa o motor de conformidade e não grava na escala.
        </p>
      </div>
      <form action="/simulador/nova" className="max-w-xl">
        <label className="space-y-2 text-sm" htmlFor="simulation-version">
          <span className="font-medium">Escala</span>
          <Select id="simulation-version" name="versao" defaultValue={versionId} key={versionId}>
            <option value="">Escolha a versão</option>
            {choices.versions.map((version) => (
              <option key={version.id} value={version.id}>{version.label}</option>
            ))}
          </Select>
        </label>
        <button type="submit" className="mt-3 text-sm underline">Carregar escala</button>
      </form>
      {source?.missing ? <p className="text-sm">Aplique a migration do simulador no Supabase antes de continuar.</p> : null}
      {source?.failed ? <p className="text-sm">Não foi possível ler esta versão.</p> : null}
      {source?.source ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Período {formatIsoDate(source.source.periodStart)} – {formatIsoDate(source.source.periodEnd)} · {source.source.timeZone}
          </p>
          <SimulationForm versionId={versionId} shifts={source.source.shifts} />
        </div>
      ) : null}
    </div>
  );
}
