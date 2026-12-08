import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EmployeeForm } from "@/components/employees/employee-form";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { listStructure } from "@/modules/companies/data/structure";
import { getEmployeeDetail, listUnions } from "@/modules/employees/data/employees";

export const dynamic = "force-dynamic";

const notices: Record<string, string> = {
  funcionario: "Funcionário gravado.",
  contrato: "O funcionário foi gravado. O contrato não entrou; revise essa seção.",
  cpf: "O funcionário foi gravado. O CPF não entrou; revise essa seção.",
  filiacao: "O funcionário foi gravado. A filiação não entrou; revise essa seção.",
};

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function EmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) redirect("/empresa");

  const employee = await getEmployeeDetail(
    workspace.supabase,
    workspace.organization.id,
    id,
    workspace.permissions.readSensitive,
  );
  if (!employee) notFound();

  const [structure, unions, query] = await Promise.all([
    listStructure(workspace.supabase, workspace.organization.id),
    workspace.permissions.readSensitive ? listUnions(workspace.supabase, workspace.organization.id) : Promise.resolve([]),
    searchParams,
  ]);
  const notice = notices[one(query.aviso)];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{employee.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <Link href="/funcionarios">Voltar à lista</Link>
        </p>
      </div>
      {notice ? (
        <p className="text-sm" role="status">
          {notice}
        </p>
      ) : null}
      <EmployeeForm
        employeeId={employee.id}
        contractId={employee.contractId || undefined}
        membershipId={employee.membershipId || undefined}
        canEdit={workspace.permissions.editEmployees}
        canChangeStatus={workspace.permissions.changeStatus}
        canReadSensitive={workspace.permissions.readSensitive}
        canCreateUnion={workspace.permissions.editStructure}
        establishments={structure.establishments}
        departments={structure.departments}
        categories={structure.categories}
        unions={unions}
        values={{
          registration: employee.registration,
          name: employee.name,
          hireDate: employee.hireDate,
          jobTitle: employee.jobTitle,
          jobFunction: employee.jobFunction,
          establishmentId: employee.establishmentId,
          departmentId: employee.departmentId,
          categoryId: employee.categoryId,
          status: employee.status,
          contractType: employee.contractType,
          regime: employee.regime,
          weeklyHours: employee.weeklyHours,
          dailyHours: employee.dailyHours,
          cpf: employee.cpf,
          unionId: employee.unionId,
          newUnionName: "",
          unionValidFrom: employee.unionValidFrom,
          unionValidTo: employee.unionValidTo,
        }}
      />
    </div>
  );
}
