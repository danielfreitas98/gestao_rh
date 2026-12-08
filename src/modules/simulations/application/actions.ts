"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { readText, type FormState } from "@/lib/forms/state";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import { loadSimulationSource } from "@/modules/simulations/data/simulations";
import { parseCents, simulationRequestSchema } from "@/modules/simulations/domain/input";
import { simulate, type ShiftEdit } from "@/modules/simulations/domain/simulate";

export async function runSimulationAction(_state: FormState, formData: FormData): Promise<FormState> {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions?.runSimulation) {
    return { status: "error", message: "Você não tem permissão para simular." };
  }

  const versionId = readText(formData, "scheduleVersionId");
  let body: unknown;
  try {
    body = JSON.parse(readText(formData, "scenario"));
  } catch {
    return { status: "error", message: "A simulação não passou na validação." };
  }
  const parsed = simulationRequestSchema.safeParse(body);
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revise o cenário." };
  const hourlyCents = parseCents(parsed.data.hourlyReais);
  if (hourlyCents == null) return { status: "error", message: "Informe o valor da hora. Use vírgula nos centavos." };

  const loaded = await loadSimulationSource(workspace.supabase, workspace.organization.id, versionId);
  if (loaded.missing) return { status: "error", message: "Aplique a migration de conformidade no Supabase antes de continuar." };
  if (loaded.failed || !loaded.source) return { status: "error", message: "Não foi possível ler a escala escolhida." };
  if (loaded.source.shifts.length === 0) return { status: "error", message: "Esta versão não tem turno para simular." };

  const edits: ShiftEdit[] = loaded.source.shifts.map((shift) => {
    const posted = parsed.data.shifts.find((item) => item.key === shift.key);
    return {
      key: shift.key,
      name: shift.name,
      startMinute: posted?.startMinute ?? shift.startMinute,
      endMinute: posted?.endMinute ?? shift.endMinute,
      breakMinutes: posted ? posted.breakMinutes : shift.breakMinutes,
      headcount: posted?.headcount ?? shift.headcount,
    };
  });
  const hires = parsed.data.hires.filter((hire) => edits.some((shift) => shift.key === hire.shiftKey));
  const outcome = simulate({
    timeZone: loaded.source.timeZone,
    periodStart: loaded.source.periodStart,
    periodEnd: loaded.source.periodEnd,
    establishmentId: loaded.source.establishmentId,
    baseline: loaded.source.baseline,
    slots: loaded.source.slots,
    edits,
    hires,
    adoptions: loaded.source.adoptions,
    holidays: loaded.source.holidays,
    contracts: loaded.source.contracts,
    hourlyCents,
    overtimePercent: parsed.data.overtimePercent,
  });
  if (!outcome.ok) return { status: "error", message: outcome.message };

  const saved = await workspace.supabase.rpc("save_simulation", {
    payload: {
      schedule_version_id: versionId,
      name: parsed.data.name,
      assumptions: { hourlyCents, overtimePercent: parsed.data.overtimePercent, shifts: edits, hires },
      summary: outcome.summary,
      occurrences: { added: outcome.added, removed: outcome.removed },
    },
  });
  if (saved.error || !saved.data) return { status: "error", message: databaseMessage(saved.error ?? {}) };

  revalidatePath("/simulador");
  redirect(`/simulador/${saved.data}`);
}
