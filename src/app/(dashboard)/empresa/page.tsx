import Link from "next/link";
import { redirect } from "next/navigation";
import { CategoryForm } from "@/components/company/category-form";
import { CompanyForm } from "@/components/company/company-form";
import { DepartmentForm } from "@/components/company/department-form";
import { EstablishmentForm } from "@/components/company/establishment-form";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listStructure } from "@/modules/companies/data/structure";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { roleLabels } from "@/modules/companies/domain/access";
import { brazilTimezones } from "@/modules/companies/domain/schemas";

export const dynamic = "force-dynamic";

const blankCompany = {
  legalName: "",
  tradeName: "",
  cnpj: "",
  cnae: "",
  street: "",
  streetNumber: "",
  district: "",
  city: "",
  state: "",
  postalCode: "",
};

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function CompanyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") {
    return <p className="text-sm">Não foi possível ler a empresa no banco.</p>;
  }

  if (!workspace.organization || !workspace.role || !workspace.permissions) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Empresa</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {workspace.memberships.length > 0
              ? "Escolha a empresa ativa para continuar."
              : "Cadastre a empresa. Quem cria o registro entra como administrador. Se o convite foi feito para este e-mail, entrar de novo vincula a conta à empresa."}
          </p>
        </div>
        {workspace.memberships.length > 0 ? (
          <OrganizationPicker memberships={workspace.memberships} />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Nova empresa</CardTitle>
            </CardHeader>
            <CardContent>
              <CompanyForm values={blankCompany} canEdit />
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  const params = await searchParams;
  const structure = await listStructure(workspace.supabase, workspace.organization.id);
  const establishment = structure.establishments.find((item) => item.id === one(params.estabelecimento));
  const department = structure.departments.find((item) => item.id === one(params.departamento));
  const category = structure.categories.find((item) => item.id === one(params.categoria));
  const canEdit = workspace.permissions.editStructure;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Empresa</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {workspace.organization.legalName} · {roleLabels[workspace.role]}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dados da empresa</CardTitle>
        </CardHeader>
        <CardContent>
          <CompanyForm
            canEdit={canEdit}
            values={{
              legalName: workspace.organization.legalName,
              tradeName: workspace.organization.tradeName ?? "",
              cnpj: workspace.organization.cnpj,
              cnae: workspace.organization.cnae ?? "",
              street: workspace.organization.street ?? "",
              streetNumber: workspace.organization.streetNumber ?? "",
              district: workspace.organization.district ?? "",
              city: workspace.organization.city ?? "",
              state: workspace.organization.state ?? "",
              postalCode: workspace.organization.postalCode ?? "",
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Estabelecimentos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <ul className="divide-y divide-border text-sm">
            {structure.establishments.length === 0 ? (
              <li className="py-2 text-muted-foreground">Nenhum estabelecimento.</li>
            ) : (
              structure.establishments.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {item.name}
                    <span className="text-muted-foreground"> · {item.timezone}</span>
                  </span>
                  {canEdit ? (
                    <Link className="underline-offset-4 hover:underline" href={`/empresa?estabelecimento=${item.id}`}>
                      Editar
                    </Link>
                  ) : null}
                </li>
              ))
            )}
          </ul>
          {canEdit ? (
            <EstablishmentForm
              key={establishment?.id ?? "novo-estabelecimento"}
              establishmentId={establishment?.id}
              values={{
                name: establishment?.name ?? "",
                cnpj: establishment?.cnpj ?? "",
                city: establishment?.city ?? "",
                state: establishment?.state ?? "",
                timezone: brazilTimezones.find((item) => item === establishment?.timezone) ?? "America/Sao_Paulo",
              }}
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Departamentos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <ul className="divide-y divide-border text-sm">
            {structure.departments.length === 0 ? (
              <li className="py-2 text-muted-foreground">Nenhum departamento.</li>
            ) : (
              structure.departments.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {item.name}
                    {item.establishmentName ? (
                      <span className="text-muted-foreground"> · {item.establishmentName}</span>
                    ) : null}
                  </span>
                  {canEdit ? (
                    <Link className="underline-offset-4 hover:underline" href={`/empresa?departamento=${item.id}`}>
                      Editar
                    </Link>
                  ) : null}
                </li>
              ))
            )}
          </ul>
          {canEdit ? (
            <DepartmentForm
              key={department?.id ?? "novo-departamento"}
              departmentId={department?.id}
              establishments={structure.establishments}
              values={{
                name: department?.name ?? "",
                establishmentId: department?.establishmentId ?? "",
              }}
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Categorias</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <ul className="divide-y divide-border text-sm">
            {structure.categories.length === 0 ? (
              <li className="py-2 text-muted-foreground">Nenhuma categoria.</li>
            ) : (
              structure.categories.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                  <span>{item.name}</span>
                  {canEdit ? (
                    <Link className="underline-offset-4 hover:underline" href={`/empresa?categoria=${item.id}`}>
                      Editar
                    </Link>
                  ) : null}
                </li>
              ))
            )}
          </ul>
          {canEdit ? (
            <CategoryForm
              key={category?.id ?? "nova-categoria"}
              categoryId={category?.id}
              values={{ name: category?.name ?? "" }}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
