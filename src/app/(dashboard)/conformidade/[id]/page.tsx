import Link from "next/link";
import { redirect } from "next/navigation";
import { OccurrenceTable } from "@/components/compliance/occurrence-table";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { loadAnalysis } from "@/modules/compliance/data/compliance";

export const dynamic = "force-dynamic";

export default async function ComplianceAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization) redirect("/conformidade");

  const loaded = await loadAnalysis(workspace.supabase, workspace.organization.id, id);
  if (loaded.missing) return <p className="text-sm">Aplique a migration de conformidade no Supabase antes de continuar.</p>;
  if (loaded.failed) return <p className="text-sm">Não foi possível ler a análise.</p>;
  if (!loaded.analysis) return <p className="text-sm">Análise não encontrada.</p>;

  const summary = loaded.analysis.summary;
  const errorText = summary && typeof summary === "object" && "error" in summary ? String(summary.error) : null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/conformidade">Conformidade</Link>
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{loaded.analysis.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {loaded.analysis.period} · regras consultadas em {loaded.analysis.rulesAsOf} · {loaded.analysis.status === "failed" ? "análise interrompida" : "análise concluída"}
        </p>
      </div>
      {errorText ? <p className="text-sm">{errorText}</p> : null}
      {loaded.analysis.truncated ? <p className="text-sm">A lista mostra as primeiras 5000 ocorrências.</p> : null}
      <OccurrenceTable rows={loaded.occurrences} />
    </div>
  );
}
