import Link from "next/link";
import { redirect } from "next/navigation";
import { ImportForm } from "@/components/employees/import-form";
import { loadWorkspace } from "@/modules/companies/data/workspace";

export const dynamic = "force-dynamic";

export default async function ImportEmployeesPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) redirect("/empresa");
  if (!workspace.permissions.importEmployees) {
    return (
      <p className="text-sm text-muted-foreground">
        Seu perfil não importa funcionários. <Link href="/funcionarios">Voltar à lista</Link>
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Importar funcionários</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Se um CPF já existir na empresa, se uma matrícula se repetir ou se qualquer linha falhar, a
          importação inteira é cancelada. Nenhum funcionário dessa leva é gravado e não há atualização
          em massa. A carga horária é informada em horas.
        </p>
        <p className="mt-2 text-sm">
          <Link href="/funcionarios/importar/modelo">Baixar modelo CSV</Link>
          <span className="text-muted-foreground"> · </span>
          <Link href="/funcionarios">Voltar à lista</Link>
        </p>
      </div>
      <ImportForm />
    </div>
  );
}
