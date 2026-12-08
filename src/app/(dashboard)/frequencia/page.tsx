import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { FrequencyBoard } from "@/components/attendance/frequency-board";
import { GeofenceForm, LinkEmployeeForm, ToleranceForm } from "@/components/attendance/attendance-forms";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { listFences, listFrequency, listPeople, readLateTolerance } from "@/modules/attendance/data/attendance";

export const dynamic = "force-dynamic";

export default async function FrequencyPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return workspace.status === "ready" && workspace.memberships.length > 0 ? <OrganizationPicker memberships={workspace.memberships} /> : <p className="text-sm">Selecione a empresa antes de ver a frequência.</p>;
  }
  if (!workspace.permissions.editEmployees) return <p className="text-sm">Somente o RH visualiza as marcações.</p>;

  const [listed, people, fences, tolerance] = await Promise.all([
    listFrequency(workspace.supabase, workspace.organization.id),
    listPeople(workspace.supabase, workspace.organization.id),
    listFences(workspace.supabase, workspace.organization.id),
    readLateTolerance(workspace.supabase, workspace.organization.id),
  ]);
  if (listed.missing || fences.missing || tolerance.missing) return <p className="text-sm">Aplique a migration de ponto no Supabase antes de continuar.</p>;
  if (listed.failed || fences.failed) return <p className="text-sm">Não foi possível ler a frequência.</p>;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Frequência</h1>
          <p className="mt-1 text-sm text-muted-foreground">Marcações do aplicativo e do AFD. A escala publicada não muda.</p>
        </div>
        <Link href="/frequencia/importar" className="text-sm underline">Importar AFD</Link>
      </div>
      <FrequencyBoard rows={listed.rows} canApprove={workspace.permissions.editEmployees} />
      {workspace.permissions.editStructure ? (
        <section className="space-y-4">
          <h2 className="text-lg font-medium">Raio do estabelecimento</h2>
          {fences.rows.map((fence) => (
            <div key={fence.id} className="space-y-2 rounded-lg border border-border p-4">
              <p className="text-sm font-medium">{fence.name}</p>
              <p className="text-sm text-muted-foreground">
                {fence.radiusMeters == null ? "Sem raio." : `Raio atual: ${fence.radiusMeters} m.`}
              </p>
              <GeofenceForm establishmentId={fence.id} />
            </div>
          ))}
          <h2 className="text-lg font-medium">Tolerância de atraso</h2>
          <ToleranceForm minutes={tolerance.minutes} />
          <h2 className="text-lg font-medium">Vincular colaborador</h2>
          <LinkEmployeeForm people={people} />
        </section>
      ) : null}
    </div>
  );
}
