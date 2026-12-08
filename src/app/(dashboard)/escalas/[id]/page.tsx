import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ScheduleBoard } from "@/components/schedules/schedule-board";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { loadScheduleScreen } from "@/modules/schedules/data/schedules";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function SchedulePage({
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
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível abrir a escala.</p>;
  if (!workspace.organization || !workspace.permissions) redirect("/escalas");

  const query = await searchParams;
  const loaded = await loadScheduleScreen(
    workspace.supabase,
    workspace.organization.id,
    id,
    one(query.versao),
    one(query.dia),
    workspace.permissions,
  );
  if ("missing" in loaded) {
    return <p className="text-sm">Aplique a migration de escalas no Supabase antes de continuar.</p>;
  }
  if ("absent" in loaded) notFound();
  if ("failed" in loaded) return <p className="text-sm">Não foi possível abrir a escala.</p>;

  return (
    <div className="space-y-4">
      <p className="text-sm">
        <Link href="/escalas">Escalas</Link>
      </p>
      <ScheduleBoard screen={loaded.screen} />
    </div>
  );
}
