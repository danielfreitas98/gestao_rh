import Link from "next/link";
import { redirect } from "next/navigation";
import { Temporal } from "temporal-polyfill";
import { loadWorkspace } from "@/modules/companies/data/workspace";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.permissions?.editEmployees) return <p className="text-sm">Somente o RH exporta os relatórios.</p>;
  const today = Temporal.Now.plainDateISO("America/Sao_Paulo");
  const from = today.subtract({ days: 30 }).toString();
  const to = today.toString();
  const frequency = `de=${from}&ate=${to}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Relatórios</h1>
        <p className="mt-1 text-sm text-muted-foreground">A conformidade usa a última análise concluída. A frequência usa os últimos 30 dias, sem CPF.</p>
      </div>
      <ul className="space-y-3 text-sm">
        <li><Link href="/relatorios/arquivo?tipo=conformidade&formato=xlsx">Conformidade em Excel</Link></li>
        <li><Link href="/relatorios/arquivo?tipo=conformidade&formato=pdf">Conformidade em PDF</Link></li>
        <li><Link href={`/relatorios/arquivo?tipo=frequencia&formato=xlsx&${frequency}`}>Frequência em Excel</Link></li>
        <li><Link href={`/relatorios/arquivo?tipo=frequencia&formato=pdf&${frequency}`}>Frequência em PDF</Link></li>
      </ul>
    </div>
  );
}
