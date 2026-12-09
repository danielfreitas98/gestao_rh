import Link from "next/link";
import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { DeleteDraftButton } from "@/components/schedules/delete-draft-button";
import { ScheduleBoard } from "@/components/schedules/schedule-board";
import { Button } from "@/components/ui/button";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { listSchedules, loadScheduleScreen } from "@/modules/schedules/data/schedules";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível ler as escalas.</p>;
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Escalas</h1>
        {workspace.memberships.length > 0 ? (
          <OrganizationPicker memberships={workspace.memberships} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Cadastre a empresa antes de montar escalas. <Link href="/empresa">Abrir empresa</Link>
          </p>
        )}
      </div>
    );
  }

  const listed = await listSchedules(workspace.supabase, workspace.organization.id);
  if (listed.missing) {
    return <p className="text-sm">Aplique a migration de escalas no Supabase antes de continuar.</p>;
  }
  if (listed.failed) return <p className="text-sm">Não foi possível ler as escalas.</p>;

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const published = listed.items.filter((item) => item.publishedVersionId && item.periodStart && item.periodEnd);
  const requested = one((await searchParams).escala);
  const current =
    published.find((item) => item.id === requested) ??
    published.find((item) => item.periodStart && item.periodEnd && item.periodStart <= today && item.periodEnd >= today) ??
    published[0] ??
    null;
  const screen = current
    ? await loadScheduleScreen(
        workspace.supabase,
        workspace.organization.id,
        current.id,
        current.publishedVersionId ?? "",
        "",
        workspace.permissions,
      )
    : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Escalas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {current ? "Calendário da escala publicada." : "Nenhuma escala publicada ainda."}
          </p>
        </div>
        {workspace.permissions.editScheduleDraft ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/escalas/nova">Nova escala</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/escalas/automatica">Escala automática</Link>
            </Button>
          </div>
        ) : null}
      </div>

      {screen && "screen" in screen ? <ScheduleBoard screen={screen.screen} /> : null}
      {screen && "failed" in screen ? <p className="text-sm">Não foi possível abrir o calendário publicado.</p> : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Todas as escalas</h2>
        {listed.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma escala ainda.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {listed.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <Link href={item.publishedVersionId ? `/escalas?escala=${item.id}` : `/escalas/${item.id}`} className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {item.patternLabel} · {item.establishmentName} · {item.statusLabel} · {item.periodLabel}
                    {item.draftVersionId && item.publishedVersionId ? " · há rascunho" : ""}
                  </span>
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/escalas/${item.id}`}>{item.draftVersionId && !item.publishedVersionId ? "Abrir rascunho" : "Abrir"}</Link>
                  </Button>
                  {workspace.permissions?.editScheduleDraft && item.draftVersionId ? <DeleteDraftButton scheduleId={item.id} /> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
