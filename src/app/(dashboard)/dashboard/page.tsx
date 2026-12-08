import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/tables/data-table";
import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { loadWorkspace } from "@/modules/companies/data/workspace";

type AccountRow = {
  field: string;
  value: string;
};

const columns: ColumnDef<AccountRow, unknown>[] = [
  { accessorKey: "field", header: "Campo" },
  { accessorKey: "value", header: "Valor" },
];

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeZone: "America/Sao_Paulo",
});

export default async function DashboardPage() {
  if (!getPublicEnv().ok) redirect("/login");

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;

  let profileName = "Ainda não gravado";
  let profileSince = "—";
  let profileNotice: string | null = null;

  if (user) {
    const profile = await supabase
      .from("profiles")
      .select("full_name, created_at")
      .eq("id", user.id)
      .maybeSingle();

    if (profile.error && (profile.error.code === "42P01" || profile.error.code === "PGRST205")) {
      profileNotice = "Aplique a migration de profiles no Supabase para gravar o nome da conta.";
    } else if (profile.data) {
      profileName = profile.data.full_name || "Sem nome";
      profileSince = profile.data.created_at
        ? dateFormatter.format(new Date(profile.data.created_at))
        : "—";
    }
  }

  const workspace = user ? await loadWorkspace() : null;
  if (workspace?.status === "ready" && workspace.memberships.length === 0) redirect("/empresa");
  const companyName =
    workspace?.status === "ready" && workspace.organization
      ? workspace.organization.legalName
      : null;
  const chooseCompany = workspace?.status === "ready" && workspace.memberships.length > 0 && !companyName;

  const rows: AccountRow[] = [
    { field: "Nome no perfil", value: profileName },
    { field: "E-mail da conta", value: user?.email ?? "—" },
    { field: "Conta desde", value: profileSince },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Início</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A sessão está ativa. Empresa, funcionários e escalas saem do banco da organização selecionada.
        </p>
      </div>

      {profileNotice ? (
        <p className="rounded-md border border-border bg-card px-4 py-3 text-sm">{profileNotice}</p>
      ) : (
        <p className="text-sm text-success">Perfil da conta lido no banco.</p>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle>Sessão</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-success">Autenticada</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Empresa</CardTitle>
          </CardHeader>
          <CardContent>
            {companyName ? (
              <p className="text-sm">
                <Link href="/empresa">{companyName}</Link>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                <Link href="/empresa">{chooseCompany ? "Escolher empresa" : "Cadastrar a empresa"}</Link>
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Escalas</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm">
              <Link href="/escalas">Abrir escalas</Link>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Simulador</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm">
              <Link href="/simulador">Comparar um cenário</Link>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Frequência</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm">
              <Link href="/frequencia">Ver marcações</Link>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Dados sensíveis</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Filiação sindical e saúde não aparecem nesta ficha.
            </p>
          </CardContent>
        </Card>
      </div>

      <DataTable columns={columns} data={rows} caption="Dados da conta autenticada" />
    </div>
  );
}
