import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { loadPunchContext } from "@/modules/attendance/data/attendance";

export const dynamic = "force-dynamic";

export default async function PunchPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization) {
    return workspace.status === "ready" && workspace.memberships.length > 0 ? <OrganizationPicker memberships={workspace.memberships} /> : <p className="text-sm">Selecione a empresa antes de registrar o ponto.</p>;
  }
  const loaded = await loadPunchContext(workspace.supabase, workspace.organization.id, workspace.userId);
  if (loaded.missing) return <p className="text-sm">Aplique a migration de ponto no Supabase antes de continuar.</p>;
  if (loaded.failed) return <p className="text-sm">Não foi possível ler o ponto.</p>;

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Ponto</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {loaded.punch ? `${loaded.punch.employeeName} · ${loaded.punch.establishmentName}` : "A conta ainda não está vinculada a um funcionário."}
        </p>
      </div>
      {loaded.punch ? (
        <PunchPanel acknowledged={loaded.punch.acknowledged} radiusMeters={loaded.punch.radiusMeters} recent={loaded.punch.recent} />
      ) : (
        <p className="text-sm">Peça ao RH para vincular esta conta em Frequência. O registro não usa foto.</p>
      )}
    </div>
  );
}
