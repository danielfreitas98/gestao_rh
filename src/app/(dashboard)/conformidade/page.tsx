import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { DeleteHolidayButton, HolidayForm } from "@/components/compliance/compliance-forms";
import { OccurrenceTable } from "@/components/compliance/occurrence-table";
import { formatIsoDate } from "@/lib/forms/state";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { loadComplianceHome, loadPublishedReadings, statuteRows } from "@/modules/compliance/data/compliance";

export const dynamic = "force-dynamic";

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
  const readings = await loadPublishedReadings(workspace.supabase, workspace.organization.id);
  const catalog = statuteRows();
  const canEditHolidays = workspace.permissions.adoptRules;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Conformidade</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          A leitura usa a CLT e a EC 141/2026 pela data da escala publicada. Até 15/12/2026 valem 8 horas, 44 horas semanais e um descanso de 24 horas. De 16/12/2026 a 15/12/2027, 8h24, 42 horas e dois descansos. A partir de 16/12/2027, 8 horas, 40 horas e dois descansos. O intervalo, o descanso entre jornadas, o domingo, o feriado e a hora noturna entram na mesma conta.
        </p>
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Escalas publicadas</h2>
        {readings.failed ? <p className="text-sm">Não foi possível ler as escalas publicadas.</p> : null}
        {!readings.failed && readings.readings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma escala publicada. A leitura começa quando uma versão é publicada. <Link href="/escalas">Abrir escalas</Link>
          </p>
        ) : null}
        {readings.readings.map((reading) => (
          <article key={reading.id} className="space-y-3 rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-base font-medium">{reading.title}</h3>
                <p className="text-sm text-muted-foreground">{reading.period}</p>
              </div>
              <p className="text-sm">{reading.failed ? "A leitura não fechou." : reading.laborCount === 0 ? "Dentro das regras medidas." : `${reading.laborCount} pontos fora da regra.`}</p>
            </div>
            {reading.occurrences.length > 0 ? <OccurrenceTable rows={reading.occurrences} /> : null}
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Regras em vigor</h2>
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Regras da CLT e da EC 141/2026</caption>
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Regra</th>
                <th className="px-4 py-3 font-medium">Vigência</th>
                <th className="px-4 py-3 font-medium">Parâmetros</th>
              </tr>
            </thead>
            <tbody>
              {catalog.map((rule) => (
                <tr key={rule.versionId} className="border-t border-border align-top">
                  <td className="px-4 py-3">
                    <span className="block font-medium">{rule.name}</span>
                    <span className="mt-1 block text-muted-foreground">{rule.basis}</span>
                  </td>
                  <td className="px-4 py-3">{rule.validTo ? `${formatIsoDate(rule.validFrom)} a ${formatIsoDate(rule.validTo)}` : `A partir de ${formatIsoDate(rule.validFrom)}`}</td>
                  <td className="px-4 py-3">{rule.parameters}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Feriados da empresa</h2>
        <p className="text-sm text-muted-foreground">Os feriados nacionais fixos e a Sexta-feira da Paixão já entram na leitura. Aqui ficam os feriados locais.</p>
        {canEditHolidays ? <HolidayForm establishments={home.establishments} /> : null}
        {home.holidays.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum feriado local cadastrado.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {home.holidays.map((holiday) => (
              <li key={holiday.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="text-sm">
                  {formatIsoDate(holiday.date)} · {holiday.name} · {holiday.establishmentName}
                </span>
                {canEditHolidays ? <DeleteHolidayButton holiday={holiday} /> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
