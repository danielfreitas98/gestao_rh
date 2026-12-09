import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { ScheduleWizard } from "@/components/schedules/schedule-wizard";
import { listStructure } from "@/modules/companies/data/structure";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { addIsoDays } from "@/modules/schedules/domain/time";

export const dynamic = "force-dynamic";

export default async function NewSchedulePage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível abrir o assistente.</p>;
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Nova escala</h1>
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Nova escala</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          O assistente gera um rascunho. Analista, gestor e administrador editam; só gestor e administrador publicam.
        </p>
      </div>
      {structure.establishments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Cadastre um estabelecimento antes da escala. <Link href="/empresa">Abrir empresa</Link>
        </p>
      ) : (
        <ScheduleWizard
          establishments={structure.establishments.map((item) => ({
            id: item.id,
            name: item.name,
            timezone: item.timezone,
          }))}
          periodStart={today}
          periodEnd={addIsoDays(today, 27)}
          canPublish={workspace.permissions.publishSchedule}
        />
      )}
    </div>
  );
}
