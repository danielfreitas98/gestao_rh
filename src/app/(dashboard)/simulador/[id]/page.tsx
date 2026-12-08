import Link from "next/link";
import { redirect } from "next/navigation";
import { formatIsoDate } from "@/lib/forms/state";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { meterName } from "@/modules/compliance/domain/parameters";
import { loadScenario } from "@/modules/simulations/data/simulations";
import { formatDuration } from "@/modules/schedules/domain/time";

export const dynamic = "force-dynamic";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const classLabels: Record<string, string> = {
  labor_rule: "Regra trabalhista",
  contract: "Contrato",
  allocation: "Alocação",
  parameterization: "Pendência",
  adoption_conflict: "Conflito de adoção",
  attendance: "Ponto",
};

function cents(value: number | null | undefined) {
  return value == null ? "—" : money.format(value / 100);
}

function minutes(value: number | null | undefined) {
  return value == null ? "—" : formatDuration(value);
}

export default async function SimulationResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization) redirect("/simulador");

  const loaded = await loadScenario(workspace.supabase, workspace.organization.id, id);
  if (loaded.missing) return <p className="text-sm">Aplique a migration do simulador no Supabase antes de continuar.</p>;
  if (loaded.failed) return <p className="text-sm">Não foi possível ler o cenário.</p>;
  if (!loaded.scenario) return <p className="text-sm">Cenário não encontrado.</p>;

  const summary = loaded.scenario.summary;
  const added = loaded.scenario.occurrences.added ?? [];
  const removed = loaded.scenario.occurrences.removed ?? [];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm"><Link href="/simulador">Simulador</Link></p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{loaded.scenario.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {loaded.scenario.scheduleName}
          {loaded.scenario.versionNumber ? ` · versão ${loaded.scenario.versionNumber}` : ""}
          {loaded.scenario.versionStatus === "published" ? " · publicada, sem alteração" : " · a escala original não foi alterada"}
        </p>
      </div>
      {summary.error ? <p className="text-sm">{summary.error}</p> : null}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <caption className="sr-only">Comparação entre a escala e a simulação</caption>
          <thead className="bg-muted text-left text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Leitura</th>
              <th className="px-4 py-3 font-medium">Escala atual</th>
              <th className="px-4 py-3 font-medium">Simulação</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border">
              <th className="px-4 py-3 text-left font-medium" scope="row">Cobertura</th>
              <td className="px-4 py-3">{summary.baselineCoverage?.covered ?? 0}/{summary.baselineCoverage?.slots ?? 0}</td>
              <td className="px-4 py-3">{summary.coverage?.covered ?? 0}/{summary.coverage?.slots ?? 0}</td>
            </tr>
            <tr className="border-t border-border">
              <th className="px-4 py-3 text-left font-medium" scope="row">Pessoas</th>
              <td className="px-4 py-3">{summary.baselinePeople ?? "—"}</td>
              <td className="px-4 py-3">{summary.simulatedPeople ?? "—"}</td>
            </tr>
            <tr className="border-t border-border">
              <th className="px-4 py-3 text-left font-medium" scope="row">Horas medidas</th>
              <td className="px-4 py-3">{minutes(summary.baseline?.workMinutes)}</td>
              <td className="px-4 py-3">{minutes(summary.simulated?.workMinutes)}</td>
            </tr>
            <tr className="border-t border-border">
              <th className="px-4 py-3 text-left font-medium" scope="row">Horas extras projetadas</th>
              <td className="px-4 py-3">{minutes(summary.baseline?.overtimeMinutes)}</td>
              <td className="px-4 py-3">{minutes(summary.simulated?.overtimeMinutes)}</td>
            </tr>
            <tr className="border-t border-border">
              <th className="px-4 py-3 text-left font-medium" scope="row">Custo estimado</th>
              <td className="px-4 py-3">{cents(summary.baseline?.estimatedCostCents)}</td>
              <td className="px-4 py-3">{cents(summary.simulated?.estimatedCostCents)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {summary.simulated?.note ? <p className="text-sm text-muted-foreground">{summary.simulated.note}</p> : null}
      <p className="text-sm text-muted-foreground">
        A cobertura conta cada dia de trabalho de cada turno. A hora extra é o que passa do teto semanal adotado ou, sem adoção, da carga do contrato. O custo é estimativa, não folha.
      </p>
      {(summary.coverage?.gaps ?? []).length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-lg font-medium">Dias abaixo da quantidade pedida</h2>
          <ul className="space-y-1 text-sm">
            {summary.coverage?.gaps?.map((gap) => (
              <li key={`${gap.date}-${gap.shiftName}`}>{formatIsoDate(gap.date)} · {gap.shiftName} · {gap.assigned} de {gap.required}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <OccurrenceList title="Ocorrências que surgiriam" rows={added} count={summary.addedCount ?? added.length} />
      <OccurrenceList title="Ocorrências que deixariam de aparecer" rows={removed} count={summary.removedCount ?? removed.length} />
    </div>
  );
}

function OccurrenceList({
  title,
  rows,
  count,
}: {
  title: string;
  rows: { employeeName?: string | null; workDate?: string | null; class?: string; code?: string; message?: string }[];
  count: number;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="text-sm text-muted-foreground">{count} {count === 1 ? "ocorrência" : "ocorrências"}</p>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {rows.map((row, index) => (
            <li key={`${row.employeeName}-${row.workDate}-${row.code}-${index}`} className="px-4 py-3 text-sm">
              <span className="font-medium">{row.employeeName || "Empresa"}</span>
              {" · "}
              {row.workDate ? formatIsoDate(row.workDate) : "período"}
              {" · "}
              {classLabels[row.class ?? ""] ?? row.class}
              {" · "}
              {meterName(row.code ?? "")}
              <span className="mt-1 block text-muted-foreground">{row.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
