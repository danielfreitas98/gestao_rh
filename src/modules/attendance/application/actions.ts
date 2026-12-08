"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { readText, type FormState } from "@/lib/forms/state";
import { parseAfd } from "@/modules/attendance/domain/afd";
import { locationNoticeVersion } from "@/modules/attendance/domain/notice";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";

const markTypes = new Set(["in", "break_start", "break_end", "out"]);

async function gate() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return { workspace: null, state: { status: "error", message: "Selecione a empresa antes de continuar." } as FormState };
  }
  return { workspace, state: null };
}

export async function acknowledgeLocationAction(_state: FormState, formData: FormData): Promise<FormState> {
  void formData;
  const current = await gate();
  if (!current.workspace?.organization) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  const link = await current.workspace.supabase
    .from("employee_user_links")
    .select("employee_id")
    .eq("organization_id", current.workspace.organization.id)
    .eq("user_id", current.workspace.userId)
    .maybeSingle();
  if (link.error || !link.data) return { status: "error", message: databaseMessage(link.error ?? { message: "attendance punch is restricted" }) };
  const saved = await current.workspace.supabase.rpc("acknowledge_location_notice", {
    target_employee: link.data.employee_id,
    version_code: locationNoticeVersion,
  });
  if (saved.error) return { status: "error", message: databaseMessage(saved.error) };
  revalidatePath("/ponto");
  return { status: "success", message: "Aviso de localização registrado." };
}

export async function recordPunchAction(_state: FormState, formData: FormData): Promise<FormState> {
  const markType = readText(formData, "markType");
  const latitude = Number(readText(formData, "latitude"));
  const longitude = Number(readText(formData, "longitude"));
  if (!markTypes.has(markType) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { status: "error", message: "A localização não foi capturada." };
  }
  const current = await gate();
  if (!current.workspace?.organization) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  const link = await current.workspace.supabase
    .from("employee_user_links")
    .select("employee_id")
    .eq("organization_id", current.workspace.organization.id)
    .eq("user_id", current.workspace.userId)
    .maybeSingle();
  if (link.error || !link.data) return { status: "error", message: "Sua conta ainda não está vinculada a um funcionário." };
  const saved = await current.workspace.supabase.rpc("record_attendance_punch", {
    target_employee: link.data.employee_id,
    mark_kind: markType,
    mark_latitude: latitude,
    mark_longitude: longitude,
  });
  if (saved.error || !saved.data) return { status: "error", message: databaseMessage(saved.error ?? {}) };
  const row = await current.workspace.supabase.from("attendance_records").select("approval_status").eq("id", saved.data).maybeSingle();
  revalidatePath("/ponto");
  revalidatePath("/frequencia");
  const status = row.data?.approval_status;
  if (status === "aprovado") return { status: "success", message: "Ponto registrado dentro do raio." };
  if (status === "fora_do_raio") return { status: "success", message: "Ponto registrado fora do raio. O RH precisa aprovar." };
  return { status: "success", message: "Ponto registrado como pendente. O estabelecimento ainda não tem raio." };
}

export async function approvePunchAction(_state: FormState, formData: FormData): Promise<FormState> {
  const recordId = readText(formData, "recordId");
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editEmployees) return { status: "error", message: "Você não tem permissão para aprovar marcação." };
  const updated = await current.workspace.supabase
    .from("attendance_records")
    .update({ approval_status: "aprovado" })
    .eq("id", recordId)
    .eq("organization_id", current.workspace.organization.id);
  if (updated.error) return { status: "error", message: databaseMessage(updated.error) };
  revalidatePath("/frequencia");
  return { status: "success", message: "Marcação aprovada." };
}

export async function saveAbsenceAction(_state: FormState, formData: FormData): Promise<FormState> {
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editEmployees) return { status: "error", message: "Você não tem permissão para gravar férias." };
  const saved = await current.workspace.supabase.rpc("save_employee_absence", {
    target_employee: readText(formData, "employeeId"),
    absence_kind: readText(formData, "kind"),
    period_start: readText(formData, "startsOn"),
    period_end: readText(formData, "endsOn"),
  });
  if (saved.error) return { status: "error", message: databaseMessage(saved.error) };
  revalidatePath("/ausencias");
  return { status: "success", message: "Período gravado. Motivo e atestado não são armazenados." };
}

export async function deleteAbsenceAction(_state: FormState, formData: FormData): Promise<FormState> {
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editEmployees) return { status: "error", message: "Você não tem permissão para remover o período." };
  const removed = await current.workspace.supabase.from("employee_absences").delete().eq("id", readText(formData, "absenceId")).eq("organization_id", current.workspace.organization.id);
  if (removed.error) return { status: "error", message: databaseMessage(removed.error) };
  revalidatePath("/ausencias");
  return { status: "success", message: "Período removido." };
}

export async function linkEmployeeAction(_state: FormState, formData: FormData): Promise<FormState> {
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editStructure) return { status: "error", message: "Você não tem permissão para vincular a conta." };
  const linked = await current.workspace.supabase.rpc("link_employee_account", {
    target_employee: readText(formData, "employeeId"),
    target_email: readText(formData, "email"),
  });
  if (linked.error) return { status: "error", message: databaseMessage(linked.error) };
  revalidatePath("/frequencia");
  return { status: "success", message: "Conta vinculada. A pessoa registra o ponto com esse login." };
}

export async function saveGeofenceAction(_state: FormState, formData: FormData): Promise<FormState> {
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editStructure) return { status: "error", message: "Você não tem permissão para gravar o raio." };
  const latitudeText = readText(formData, "latitude").replace(",", ".");
  const longitudeText = readText(formData, "longitude").replace(",", ".");
  const radiusText = readText(formData, "radiusMeters");
  const empty = latitudeText === "" && longitudeText === "" && radiusText === "";
  const latitude = empty ? null : Number(latitudeText);
  const longitude = empty ? null : Number(longitudeText);
  const radius = empty ? null : Number(radiusText);
  if (
    !empty &&
    (latitude == null || longitude == null || radius == null || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isInteger(radius) || radius < 1 || radius > 50000 || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180)
  ) {
    return { status: "error", message: "Informe latitude, longitude e um raio entre 1 e 50000 metros, ou deixe os três vazios." };
  }
  const saved = await current.workspace.supabase.rpc("save_geofence", {
    target_establishment: readText(formData, "establishmentId"),
    mark_latitude: latitude,
    mark_longitude: longitude,
    radius_meters: radius,
  });
  if (saved.error) return { status: "error", message: databaseMessage(saved.error) };
  revalidatePath("/frequencia");
  revalidatePath("/ponto");
  return { status: "success", message: "Raio do estabelecimento gravado." };
}

export async function saveToleranceAction(_state: FormState, formData: FormData): Promise<FormState> {
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editStructure) return { status: "error", message: "Você não tem permissão para gravar a tolerância." };
  const raw = readText(formData, "minutes");
  const minutes = raw === "" ? null : Number(raw);
  if (minutes != null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 180)) {
    return { status: "error", message: "A tolerância fica entre 0 e 180 minutos, ou vazia para não classificar atraso." };
  }
  const saved = await current.workspace.supabase.rpc("save_late_tolerance", {
    target_org: current.workspace.organization.id,
    minutes,
  });
  if (saved.error) return { status: "error", message: databaseMessage(saved.error) };
  revalidatePath("/frequencia");
  return { status: "success", message: minutes == null ? "Atraso deixou de ser classificado." : "Tolerância de atraso gravada." };
}

export async function importAfdAction(_state: FormState, formData: FormData): Promise<FormState> {
  const current = await gate();
  if (!current.workspace?.organization || !current.workspace.permissions) return current.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };
  if (!current.workspace.permissions.editEmployees) return { status: "error", message: "Você não tem permissão para importar o AFD." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 5_000_000) {
    return { status: "error", message: "Envie um arquivo .txt de até 5 MB." };
  }
  const parsed = parseAfd(new Uint8Array(await file.arrayBuffer()));
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const saved = await current.workspace.supabase.rpc("import_afd_batch", {
    target_org: current.workspace.organization.id,
    file_name: file.name.split(/[/\\]/).pop() || "AFD.txt",
    marks: parsed.marks,
  });
  if (saved.error) return { status: "error", message: databaseMessage(saved.error) };
  const result = saved.data as { status?: string; message?: string; count?: number } | null;
  revalidatePath("/frequencia");
  if (result?.status === "imported") return { status: "success", message: `${result.count ?? parsed.marks.length} marcações gravadas. A escala não foi alterada.` };
  return { status: "error", message: databaseMessage({ message: result?.message ?? "afd file is invalid" }) };
}
