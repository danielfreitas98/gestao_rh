"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";
import { readText, type FormState } from "@/lib/forms/state";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import { loadRealizedContext } from "@/modules/attendance/data/attendance";
import { readAnalysisInput } from "@/modules/compliance/data/compliance";
import { analyze } from "@/modules/compliance/domain/engine";

async function readyWorkspace() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return { workspace: null, state: { status: "error", message: "Selecione a empresa antes de continuar." } as FormState };
  }
  return { workspace, state: null };
}

export async function adoptBundleAction(_state: FormState, formData: FormData): Promise<FormState> {
  void formData;
  const gate = await readyWorkspace();
  if (!gate.workspace?.organization || !gate.workspace.permissions) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!gate.workspace.permissions.adoptRules) return { status: "error", message: "Você não tem permissão para adotar regras." };

  const adopted = await gate.workspace.supabase.rpc("adopt_standard_bundle", { target_org: gate.workspace.organization.id });
  if (adopted.error) return { status: "error", message: databaseMessage(adopted.error) };

  revalidatePath("/conformidade");
  return {
    status: "success",
    message: adopted.data === 0 ? "O bundle já estava adotado nesta empresa." : "Bundle adotado. As regras passam a valer nesta empresa.",
  };
}

export async function adoptJornadaAction(_state: FormState, formData: FormData): Promise<FormState> {
  void formData;
  const gate = await readyWorkspace();
  if (!gate.workspace?.organization || !gate.workspace.permissions) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!gate.workspace.permissions.adoptRules) return { status: "error", message: "Você não tem permissão para adotar regras." };

  const adopted = await gate.workspace.supabase.rpc("adopt_jornada_5x2", { target_org: gate.workspace.organization.id });
  if (adopted.error) return { status: "error", message: databaseMessage(adopted.error) };

  revalidatePath("/conformidade");
  return {
    status: "success",
    message: adopted.data === 0 ? "A jornada 5x2 já estava adotada nesta empresa." : "Jornada 5x2 adotada. As fases passam a valer nesta empresa.",
  };
}

const holidaySchema = z.object({
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data."),
  name: z.string().trim().min(2, "Informe o nome.").max(160),
  establishmentId: z.string(),
});

export async function saveHolidayAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = holidaySchema.safeParse({
    holidayDate: readText(formData, "holidayDate"),
    name: readText(formData, "name"),
    establishmentId: readText(formData, "establishmentId"),
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revise o feriado." };

  const gate = await readyWorkspace();
  if (!gate.workspace?.organization || !gate.workspace.permissions) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!gate.workspace.permissions.adoptRules) return { status: "error", message: "Você não tem permissão para cadastrar feriado." };

  const inserted = await gate.workspace.supabase.from("holidays").insert({
    organization_id: gate.workspace.organization.id,
    establishment_id: parsed.data.establishmentId || null,
    holiday_date: parsed.data.holidayDate,
    name: parsed.data.name,
    source: "cadastro-da-empresa",
  });
  if (inserted.error) return { status: "error", message: databaseMessage(inserted.error) };

  revalidatePath("/conformidade");
  return { status: "success", message: "Feriado gravado." };
}

export async function deleteHolidayAction(_state: FormState, formData: FormData): Promise<FormState> {
  const holidayId = readText(formData, "holidayId");
  if (!holidayId) return { status: "error", message: "Não foi possível remover o feriado." };
  const gate = await readyWorkspace();
  if (!gate.workspace?.organization || !gate.workspace.permissions) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!gate.workspace.permissions.adoptRules) return { status: "error", message: "Você não tem permissão para remover feriado." };

  const removed = await gate.workspace.supabase
    .from("holidays")
    .delete()
    .eq("id", holidayId)
    .eq("organization_id", gate.workspace.organization.id);
  if (removed.error) return { status: "error", message: databaseMessage(removed.error) };

  revalidatePath("/conformidade");
  return { status: "success", message: "Feriado removido." };
}

export async function runComplianceAction(_state: FormState, formData: FormData): Promise<FormState> {
  const versionId = readText(formData, "scheduleVersionId");
  if (!versionId) return { status: "error", message: "Escolha a versão da escala." };

  const gate = await readyWorkspace();
  if (!gate.workspace?.organization || !gate.workspace.permissions) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!gate.workspace.permissions.runCompliance) return { status: "error", message: "Você não tem permissão para analisar a escala." };

  const loaded = await readAnalysisInput(gate.workspace.supabase, gate.workspace.organization.id, versionId);
  if (loaded.error || !loaded.input) return { status: "error", message: databaseMessage(loaded.error ?? {}) };

  const realized = await loadRealizedContext(gate.workspace.supabase, gate.workspace.organization.id, loaded.input.periodStart, loaded.input.periodEnd);
  if (!realized.missing && realized.failed) return { status: "error", message: "Não foi possível ler as marcações para a análise." };
  const result = analyze(realized.context ? { ...loaded.input, realized: realized.context } : loaded.input);
  let rulesAsOf: string;
  try {
    rulesAsOf = Temporal.Now.zonedDateTimeISO(loaded.input.timeZone).toPlainDate().toString();
  } catch {
    return { status: "error", message: "O fuso do estabelecimento não pôde ser lido." };
  }
  const saved = await gate.workspace.supabase.rpc("save_compliance_analysis", {
    payload: {
      schedule_version_id: versionId,
      rules_as_of: rulesAsOf,
      status: result.ok ? "completed" : "failed",
      summary: result.ok
        ? {
            occurrenceCount: result.occurrences.length,
            laborCount: result.occurrences.filter((item) => item.class === "labor_rule").length,
            pendingCount: result.occurrences.filter((item) => item.class === "parameterization").length,
            attendanceCount: result.occurrences.filter((item) => item.class === "attendance").length,
          }
        : { error: result.message },
      occurrences: result.ok
        ? result.occurrences.map((item) => ({
            employee_id: item.employeeId,
            work_date: item.workDate,
            class: item.class,
            severity: item.severity,
            rule_version_id: item.ruleVersionId,
            code: item.code,
            message: item.message.slice(0, 500),
            measured: item.measured,
          }))
        : [],
    },
  });
  if (saved.error || !saved.data) return { status: "error", message: databaseMessage(saved.error ?? {}) };

  revalidatePath("/conformidade");
  if (!result.ok) return { status: "error", message: result.message };
  redirect(`/conformidade/${saved.data}`);
}
