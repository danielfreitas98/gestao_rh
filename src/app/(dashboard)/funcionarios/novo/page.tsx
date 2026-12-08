import Link from "next/link";
import { redirect } from "next/navigation";
import { EmployeeForm, emptyEmployeeForm } from "@/components/employees/employee-form";
import { listStructure } from "@/modules/companies/data/structure";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { listUnions } from "@/modules/employees/data/employees";

export const dynamic = "force-dynamic";

export default async function NewEmployeePage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    redirect("/empresa");
  }
  if (!workspace.permissions.editEmployees) {
    return (
      <p className="text-sm text-muted-foreground">
        Seu perfil consulta funcionários e não cadastra. <Link href="/funcionarios">Voltar à lista</Link>
      </p>
    );
  }

  const [structure, unions] = await Promise.all([
    listStructure(workspace.supabase, workspace.organization.id),
    workspace.permissions.readSensitive ? listUnions(workspace.supabase, workspace.organization.id) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Novo funcionário</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <Link href="/funcionarios">Voltar à lista</Link>
        </p>
      </div>
      <EmployeeForm
        values={emptyEmployeeForm}
        canEdit
        canChangeStatus={workspace.permissions.changeStatus}
        canReadSensitive={workspace.permissions.readSensitive}
        canCreateUnion={workspace.permissions.editStructure}
        establishments={structure.establishments}
        departments={structure.departments}
        categories={structure.categories}
        unions={unions}
      />
    </div>
  );
}
