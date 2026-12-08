import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { AutomaticScheduleForm } from "@/components/schedules/automatic-schedule-form";
import { listStructure } from "@/modules/companies/data/structure";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { loadActiveAdoptions } from "@/modules/compliance/data/compliance";
import { jornadaRestStart } from "@/modules/schedules/domain/proposal";
import { addIsoDays } from "@/modules/schedules/domain/time";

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
  const adoptions = await loadActiveAdoptions(workspace.supabase, workspace.organization.id);
  const adopted = "adoptions" in adoptions && adoptions.adoptions ? jornadaRestStart(adoptions.adoptions) : null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const periodStart = adopted && adopted > today ? adopted : today;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Escala automática</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          O cadastro importado vira um rascunho. Analista, gestor e administrador geram; só gestor e administrador publicam.{" "}
          <Link href="/conformidade">Abrir conformidade</Link>
        </p>
      </div>
      {"missing" in adoptions ? (
        <p className="text-sm">Aplique a migration de conformidade no Supabase antes de continuar.</p>
      ) : structure.establishments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Cadastre um estabelecimento antes da escala. <Link href="/empresa">Abrir empresa</Link>
        </p>
      ) : (
        <AutomaticScheduleForm
          establishments={structure.establishments.map((item) => ({ id: item.id, name: item.name }))}
          periodStart={periodStart}
          periodEnd={addIsoDays(periodStart, 27)}
          adopted={adopted != null}
        />
      )}
    </div>
  );
}
