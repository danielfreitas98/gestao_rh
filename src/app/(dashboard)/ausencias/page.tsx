import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { AbsenceForm, DeleteAbsenceButton } from "@/components/attendance/attendance-forms";
import { formatIsoDate } from "@/lib/forms/state";
import { listAbsences, listPeople } from "@/modules/attendance/data/attendance";
import { loadWorkspace } from "@/modules/companies/data/workspace";

export const dynamic = "force-dynamic";

const kinds: Record<string, string> = {
  vacation: "Férias",
  unavailable: "Indisponibilidade",
};

export default async function AbsencesPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return workspace.status === "ready" && workspace.memberships.length > 0 ? <OrganizationPicker memberships={workspace.memberships} /> : <p className="text-sm">Selecione a empresa antes de ver os períodos.</p>;
  }
  const [listed, people] = await Promise.all([
    listAbsences(workspace.supabase, workspace.organization.id),
    workspace.permissions.editEmployees ? listPeople(workspace.supabase, workspace.organization.id) : Promise.resolve([]),
  ]);
  if (listed.missing) return <p className="text-sm">Aplique a migration de ponto no Supabase antes de continuar.</p>;
  if (listed.failed) return <p className="text-sm">Não foi possível ler os períodos.</p>;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Férias e indisponibilidade</h1>
        <p className="mt-1 text-sm text-muted-foreground">O período bloqueia falta e atraso na análise. Motivo, CID e atestado não são gravados.</p>
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {listed.rows.length === 0 ? <li className="px-4 py-3 text-sm text-muted-foreground">Nenhum período.</li> : null}
        {listed.rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <span>{row.employeeName} · {kinds[row.kind] ?? row.kind} · {formatIsoDate(row.startsOn)} – {formatIsoDate(row.endsOn)}</span>
            {workspace.permissions?.editEmployees ? <DeleteAbsenceButton absenceId={row.id} /> : null}
          </li>
        ))}
      </ul>
      {workspace.permissions.editEmployees ? <AbsenceForm people={people} /> : null}
    </div>
  );
}
