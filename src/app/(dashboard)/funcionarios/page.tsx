import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { EmployeeTable } from "@/components/employees/employee-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { listStructure } from "@/modules/companies/data/structure";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { employeePageSize, listEmployees } from "@/modules/employees/data/employees";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") {
    return <p className="text-sm">Não foi possível ler os funcionários.</p>;
  }
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Funcionários</h1>
        {workspace.memberships.length > 0 ? (
          <OrganizationPicker memberships={workspace.memberships} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Cadastre a empresa antes de lançar funcionários. <Link href="/empresa">Abrir empresa</Link>
          </p>
        )}
      </div>
    );
  }

  const params = await searchParams;
  const q = one(params.q);
  const status = one(params.status);
  const departmentId = one(params.departmentId);
  const page = Math.max(1, Number.parseInt(one(params.page), 10) || 1);
  const [listed, structure] = await Promise.all([
    listEmployees(workspace.supabase, workspace.organization.id, { q, status, departmentId, page }),
    listStructure(workspace.supabase, workspace.organization.id),
  ]);
  const pageCount = Math.max(1, Math.ceil(listed.total / employeePageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Funcionários</h1>
          <p className="mt-1 text-sm text-muted-foreground">{listed.total} vínculos nesta empresa.</p>
        </div>
        {workspace.permissions.editEmployees ? (
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/funcionarios/importar">Importar</Link>
            </Button>
            <Button asChild>
              <Link href="/funcionarios/novo">Novo funcionário</Link>
            </Button>
          </div>
        ) : null}
      </div>

      <form action="/funcionarios" className="grid gap-3 md:grid-cols-[1fr_180px_220px_auto] md:items-end">
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="q">
            Nome ou matrícula
          </label>
          <Input id="q" name="q" defaultValue={q} />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="status">
            Situação
          </label>
          <Select id="status" name="status" defaultValue={status}>
            <option value="">Todas</option>
            <option value="active">Ativo</option>
            <option value="leave">Afastado</option>
            <option value="terminated">Desligado</option>
          </Select>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="departmentId">
            Departamento
          </label>
          <Select id="departmentId" name="departmentId" defaultValue={departmentId}>
            <option value="">Todos</option>
            {structure.departments.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </form>

      {listed.error ? <p className="text-sm">{listed.error}</p> : null}
      <EmployeeTable
        rows={listed.rows}
        page={Math.min(page, pageCount)}
        pageCount={pageCount}
        query={{ q, status, departmentId }}
      />
    </div>
  );
}
