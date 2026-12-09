import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { AutomaticScheduleForm } from "@/components/schedules/automatic-schedule-form";
import { listStructure } from "@/modules/companies/data/structure";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { phaseWindow } from "@/modules/compliance/domain/statute";

export const dynamic = "force-dynamic";

export default async function AutomaticSchedulePage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível abrir a escala automática.</p>;
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Escala automática</h1>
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
  if (!workspace.permissions.editScheduleDraft) {
    return (
      <p className="text-sm text-muted-foreground">
        O visualizador consulta as escalas, sem criar rascunho. <Link href="/escalas">Voltar</Link>
      </p>
    );
  }

  const structure = await listStructure(workspace.supabase, workspace.organization.id);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const phase = phaseWindow(today);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Escala automática</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          A proposta usa a CLT e a EC 141/2026 da data escolhida: jornada, intervalo e descanso. O rascunho traz os funcionários que cabem no turno. {phase.label}
        </p>
      </div>
      {structure.establishments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Cadastre um estabelecimento antes da escala. <Link href="/empresa">Abrir empresa</Link>
        </p>
      ) : (
        <AutomaticScheduleForm
          establishments={structure.establishments.map((item) => ({ id: item.id, name: item.name }))}
          periodStart={phase.start}
          periodEnd={phase.end}
        />
      )}
    </div>
  );
}
