import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { AdoptJornadaButton, AnalysisForm, DeleteHolidayButton, HolidayForm } from "@/components/compliance/compliance-forms";
import type { CatalogRule } from "@/modules/compliance/domain/view";
import { formatIsoDate } from "@/lib/forms/state";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { loadComplianceHome } from "@/modules/compliance/data/compliance";

export const dynamic = "force-dynamic";

const severityLabels: Record<string, string> = {
  info: "informação",
  attention: "atenção",
  critical: "crítica",
};

function validity(rule: CatalogRule) {
  const from = formatIsoDate(rule.validFrom);
  if (!rule.validTo) return `A partir de ${from}`;
  return `${from} a ${formatIsoDate(rule.validTo)}`;
}

export default async function CompliancePage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível ler a conformidade.</p>;
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Conformidade</h1>
        {workspace.memberships.length > 0 ? (
          <OrganizationPicker memberships={workspace.memberships} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Cadastre a empresa antes de analisar escalas. <Link href="/empresa">Abrir empresa</Link>
          </p>
        )}
      </div>
    );
  }

  const home = await loadComplianceHome(workspace.supabase, workspace.organization.id);
  if (home.missing) return <p className="text-sm">Aplique a migration de conformidade no Supabase antes de continuar.</p>;
  if (home.failed) return <p className="text-sm">Não foi possível ler a conformidade.</p>;
  const canAdopt = workspace.permissions.adoptRules;
  const canRun = workspace.permissions.runCompliance;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Conformidade</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          A escala é organizada pela Emenda Constitucional nº 141/2026. A duração normal é de 8 horas por dia. De 16/12/2026 a 15/12/2027 o teto semanal é de 42 horas. A partir de 16/12/2027, o teto é de 40 horas. Cada semana tem dois repousos, um deles de preferência no domingo. Os contratos em vigor entram nessa medida com o salário preservado.
        </p>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-medium">EC 141/2026</h2>
          {canAdopt ? <AdoptJornadaButton /> : null}
        </div>
        {home.phasesReady ? null : (
          <p className="text-sm">Aplique a migration da jornada 5x2 no Supabase antes de continuar.</p>
        )}
        {home.phasesReady && !home.dailyReady ? (
          <p className="text-sm">Aplique a migration da EC 141/2026 no Supabase para a duração de 8 horas diárias entrar nesta leitura.</p>
        ) : null}
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Fases da EC 141/2026</caption>
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Regra</th>
                <th className="px-4 py-3 font-medium">Vigência</th>
                <th className="px-4 py-3 font-medium">Parâmetros</th>
                <th className="px-4 py-3 font-medium">Adoção</th>
              </tr>
            </thead>
            <tbody>
              {home.catalog.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-muted-foreground">Nenhuma fase da EC 141/2026 no catálogo.</td>
                </tr>
              ) : home.catalog.map((rule) => (
                <tr key={rule.versionId} className="border-t border-border align-top">
                  <td className="px-4 py-3">
                    <span className="block font-medium">{rule.name}</span>
                    <span className="mt-1 block text-muted-foreground">{rule.basis}</span>
                  </td>
                  <td className="px-4 py-3">{validity(rule)}</td>
                  <td className="px-4 py-3">{rule.parameters}</td>
                  <td className="px-4 py-3">{rule.adopted ? `Adotada · ${severityLabels[rule.severity ?? ""] ?? rule.severity}` : "Pendente"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Feriados</h2>
        {canAdopt ? <HolidayForm establishments={home.establishments} /> : null}
        {home.holidays.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum feriado cadastrado.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {home.holidays.map((holiday) => (
              <li key={holiday.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="text-sm">
                  {formatIsoDate(holiday.date)} · {holiday.name} · {holiday.establishmentName}
                </span>
                {canAdopt ? <DeleteHolidayButton holiday={holiday} /> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Análises</h2>
        <p className="text-sm text-muted-foreground">
          A leitura da escala usa as fases adotadas da EC 141/2026. Enquanto a adoção estiver pendente, a análise registra essa pendência.
        </p>
        {canRun ? <AnalysisForm versions={home.versions} /> : (
          <p className="text-sm text-muted-foreground">A leitura está liberada. A execução fica com analista, gestor ou administrador.</p>
        )}
        {home.analyses.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma análise ainda.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {home.analyses.map((analysis) => (
              <li key={analysis.id}>
                <Link href={`/conformidade/${analysis.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/60">
                  <span className="text-sm font-medium">{analysis.label}</span>
                  <span className="text-sm text-muted-foreground">{analysis.when}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
