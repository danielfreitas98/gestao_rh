"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fieldErrorsFrom, formatIsoDate, readText, type FormState } from "@/lib/forms/state";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import { statutoryAdoptions } from "@/modules/compliance/domain/statute";
import { generateScheduleDays } from "@/modules/schedules/domain/cycle";
import { proposeAutomaticSchedule } from "@/modules/schedules/domain/proposal";
import { scheduleDraftSchema, schedulePatternSchema } from "@/modules/schedules/domain/schemas";
import { clockToMinutes } from "@/modules/schedules/domain/time";
import { loadProposalEmployees } from "@/modules/schedules/data/roster";

async function draftingWorkspace() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return { workspace: null, state: { status: "error", message: "Selecione a empresa antes de continuar." } as FormState };
  }
  if (!workspace.permissions.editScheduleDraft) {
    return {
      workspace: null,
      state: { status: "error", message: "Você não tem permissão para editar a escala." } as FormState,
    };
  }
  return { workspace, state: null };
}

export async function createScheduleAction(_state: FormState, formData: FormData): Promise<FormState> {
  const minimumRestMinutes = Number(readText(formData, "minimumRestMinutes"));
  const parsed = scheduleDraftSchema.safeParse({
    name: readText(formData, "name"),
    establishmentId: readText(formData, "establishmentId"),
    periodStart: readText(formData, "periodStart"),
    periodEnd: readText(formData, "periodEnd"),
    minimumRestMinutes,
  });
  if (!parsed.success) {
    return { status: "error", message: "Revise os campos.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const patternText = readText(formData, "pattern");
  if (patternText.length > 100_000) return { status: "error", message: "A escala não passou na validação." };
  let patternJson: unknown;
  try {
    patternJson = JSON.parse(patternText);
  } catch {
    return { status: "error", message: "A escala não passou na validação." };
  }
  const pattern = schedulePatternSchema.safeParse(patternJson);
  if (!pattern.success) return { status: "error", message: "A escala não passou na validação." };

  const generated = generateScheduleDays(pattern.data, parsed.data.periodStart, parsed.data.periodEnd);
  if (!generated.ok) return { status: "error", message: generated.message };

  const intent = readText(formData, "intent") === "publish" ? "publish" : "draft";
  const gate = await draftingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (intent === "publish" && !gate.workspace.permissions?.publishSchedule) {
    return { status: "error", message: "Somente administrador e gestor de RH publicam a escala." };
  }

  const created = await gate.workspace.supabase.rpc("create_schedule_draft", {
    payload: {
      name: parsed.data.name,
      establishment_id: parsed.data.establishmentId,
      period_start: parsed.data.periodStart,
      period_end: parsed.data.periodEnd,
      minimum_rest_minutes: parsed.data.minimumRestMinutes,
      pattern: generated.value.pattern,
      pattern_snapshot: generated.value.snapshot,
      shifts: generated.value.shifts.map((shift) => ({
        key: shift.key,
        name: shift.name.trim(),
        start_minute: shift.startMinute,
        end_minute: shift.endMinute,
        break_minutes: shift.breakMinutes ?? null,
      })),
      days: generated.value.days.map((day) => ({
        work_date: day.workDate,
        day_kind: day.kind,
        shift_key: day.shiftKey,
      })),
    },
  });
  if (created.error || !created.data) {
    return { status: "error", message: databaseMessage(created.error ?? {}) };
  }

  if (intent === "publish") {
    const version = await gate.workspace.supabase
      .from("schedule_versions")
      .select("id")
      .eq("schedule_id", created.data)
      .eq("organization_id", gate.workspace.organization.id)
      .eq("status", "draft")
      .maybeSingle();
    if (!version.error && version.data) {
      const published = await gate.workspace.supabase
        .from("schedule_versions")
        .update({
          status: "published",
          published_at: new Date().toISOString(),
          published_by: gate.workspace.userId,
        })
        .eq("id", version.data.id)
        .eq("organization_id", gate.workspace.organization.id)
        .eq("status", "draft");
      if (published.error) return { status: "error", message: databaseMessage(published.error) };
    }
  }

  revalidatePath("/escalas");
  redirect(`/escalas/${created.data}`);
}

export async function assignEmployeeAction(_state: FormState, formData: FormData): Promise<FormState> {
  const gate = await draftingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const scheduleId = readText(formData, "scheduleId");
  const inserted = await gate.workspace.supabase.from("schedule_assignments").insert({
    organization_id: gate.workspace.organization.id,
    schedule_day_id: readText(formData, "dayId"),
    employee_id: readText(formData, "employeeId"),
  });
  if (inserted.error) return { status: "error", message: databaseMessage(inserted.error) };

  revalidatePath(`/escalas/${scheduleId}`);
  return { status: "success", message: "Funcionário escalado." };
}

export async function unassignEmployeeAction(_state: FormState, formData: FormData): Promise<FormState> {
  const gate = await draftingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const scheduleId = readText(formData, "scheduleId");
  const removed = await gate.workspace.supabase
    .from("schedule_assignments")
    .delete()
    .eq("id", readText(formData, "assignmentId"))
    .eq("organization_id", gate.workspace.organization.id)
    .select("id");
  if (removed.error) return { status: "error", message: databaseMessage(removed.error) };
  if (!removed.data?.length) return { status: "error", message: "Não foi possível retirar a pessoa da escala." };

  revalidatePath(`/escalas/${scheduleId}`);
  return { status: "success", message: "Pessoa retirada da escala." };
}

export async function publishScheduleAction(_state: FormState, formData: FormData): Promise<FormState> {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions?.publishSchedule) {
    return { status: "error", message: "Somente administrador e gestor de RH publicam a escala." };
  }

  const scheduleId = readText(formData, "scheduleId");
  const published = await workspace.supabase
    .from("schedule_versions")
    .update({
      status: "published",
      published_at: new Date().toISOString(),
      published_by: workspace.userId,
    })
    .eq("id", readText(formData, "versionId"))
    .eq("organization_id", workspace.organization.id)
    .eq("status", "draft")
    .select("id");
  if (published.error) return { status: "error", message: databaseMessage(published.error) };
  if (!published.data?.length) {
    return { status: "error", message: "Somente administrador e gestor de RH publicam a escala." };
  }

  revalidatePath(`/escalas/${scheduleId}`);
  return { status: "success", message: "Escala publicada. Esta versão não pode mais ser alterada." };
}

export async function reviseScheduleAction(_state: FormState, formData: FormData): Promise<FormState> {
  const gate = await draftingWorkspace();
  if (!gate.workspace) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const scheduleId = readText(formData, "scheduleId");
  const copied = await gate.workspace.supabase.rpc("copy_schedule_version", {
    source_version: readText(formData, "versionId"),
  });
  if (copied.error) return { status: "error", message: databaseMessage(copied.error) };

  revalidatePath(`/escalas/${scheduleId}`);
  redirect(`/escalas/${scheduleId}`);
}

export async function deleteScheduleDraftAction(_state: FormState, formData: FormData): Promise<FormState> {
  const gate = await draftingWorkspace();
  if (!gate.workspace?.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const scheduleId = readText(formData, "scheduleId");
  const removed = await gate.workspace.supabase.rpc("delete_schedule_draft", { target_schedule: scheduleId });
  if (removed.error) return { status: "error", message: databaseMessage(removed.error) };

  revalidatePath("/escalas");
  revalidatePath(`/escalas/${scheduleId}`);
  redirect("/escalas");
}

export async function createAutomaticScheduleAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = scheduleDraftSchema.pick({ establishmentId: true, periodStart: true, periodEnd: true }).safeParse({
    establishmentId: readText(formData, "establishmentId"),
    periodStart: readText(formData, "periodStart"),
    periodEnd: readText(formData, "periodEnd"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Revise o estabelecimento e o período.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }
  const startMinute = clockToMinutes(readText(formData, "start"));
  if (startMinute == null) return { status: "error", message: "Informe o horário de entrada." };
  const coverage = readText(formData, "coverage") === "all_days" ? "all_days" : "weekdays";
  const minimumOnDuty = Number(readText(formData, "minimumOnDuty"));

  const gate = await draftingWorkspace();
  if (!gate.workspace?.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const roster = await loadProposalEmployees(
    gate.workspace.supabase,
    gate.workspace.organization.id,
    parsed.data.establishmentId,
    parsed.data.periodStart,
    parsed.data.periodEnd,
  );
  if ("missing" in roster) return { status: "error", message: "Aplique a migration de ponto no Supabase antes de continuar." };
  if ("failed" in roster) return { status: "error", message: "Não foi possível ler o cadastro de funcionários." };

  const proposed = proposeAutomaticSchedule({
    establishmentId: parsed.data.establishmentId,
    periodStart: parsed.data.periodStart,
    periodEnd: parsed.data.periodEnd,
    startMinute,
    adoptions: statutoryAdoptions(),
    employees: roster.employees,
    coverage,
    minimumOnDuty,
  });
  if (!proposed.ok) return { status: "error", message: proposed.message };

  const created = await gate.workspace.supabase.rpc("create_proposed_schedule", {
    payload: {
      name: `Escala automática ${formatIsoDate(parsed.data.periodStart)}`,
      establishment_id: parsed.data.establishmentId,
      period_start: parsed.data.periodStart,
      period_end: parsed.data.periodEnd,
      minimum_rest_minutes: proposed.value.minimumRestMinutes,
      pattern: proposed.value.generated.pattern,
      pattern_snapshot: {
        ...proposed.value.generated.snapshot,
        proposal: proposed.value.notice,
      },
      shifts: proposed.value.generated.shifts.map((shift) => ({
        key: shift.key,
        name: shift.name.trim(),
        start_minute: shift.startMinute,
        end_minute: shift.endMinute,
        break_minutes: shift.breakMinutes ?? null,
      })),
      days: proposed.value.generated.days.map((day) => ({
        work_date: day.workDate,
        day_kind: day.kind,
        shift_key: day.shiftKey,
      })),
      assignments: proposed.value.assignments.map((item) => ({
        employee_id: item.employeeId,
        work_date: item.workDate,
      })),
    },
  });
  if (created.error || !created.data) {
    return { status: "error", message: databaseMessage(created.error ?? {}) };
  }

  revalidatePath("/escalas");
  redirect(`/escalas/${created.data}`);
}
