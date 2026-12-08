"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fieldErrorsFrom, onlyDigits, readText, type FormState } from "@/lib/forms/state";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import { employeeFormSchema, hoursToMinutes } from "@/modules/employees/domain/schemas";
import {
  assessImportHeaders,
} from "@/modules/privacy/domain/import-guard";
import { missingRequiredHeaders, planEmployeeImport } from "@/modules/employees/domain/import-plan";
import { existingIdentifiers, importLookups } from "@/modules/employees/data/employees";
import { readSpreadsheet } from "@/modules/employees/data/read-spreadsheet";
import type { ImportState } from "@/modules/employees/domain/import-state";

function blankToNull(value: string) {
  const text = value.trim();
  return text.length === 0 ? null : text;
}

function employeeValues(data: {
  registration: string;
  name: string;
  hireDate: string;
  jobTitle: string;
  jobFunction: string;
  establishmentId: string;
  departmentId: string;
  categoryId: string;
  status: "active" | "leave" | "terminated";
}) {
  return {
    registration: data.registration,
    name: data.name,
    hire_date: data.hireDate,
    job_title: blankToNull(data.jobTitle),
    job_function: blankToNull(data.jobFunction),
    establishment_id: blankToNull(data.establishmentId),
    department_id: blankToNull(data.departmentId),
    category_id: blankToNull(data.categoryId),
    status: data.status,
  };
}

export async function saveEmployeeAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = employeeFormSchema.safeParse({
    registration: readText(formData, "registration"),
    name: readText(formData, "name"),
    hireDate: readText(formData, "hireDate"),
    jobTitle: readText(formData, "jobTitle"),
    jobFunction: readText(formData, "jobFunction"),
    establishmentId: readText(formData, "establishmentId"),
    departmentId: readText(formData, "departmentId"),
    categoryId: readText(formData, "categoryId"),
    status: readText(formData, "status") || "active",
    contractType: readText(formData, "contractType"),
    regime: readText(formData, "regime"),
    weeklyHours: readText(formData, "weeklyHours"),
    dailyHours: readText(formData, "dailyHours"),
    cpf: readText(formData, "cpf"),
    unionId: readText(formData, "unionId"),
    newUnionName: readText(formData, "newUnionName"),
    unionValidFrom: readText(formData, "unionValidFrom"),
    unionValidTo: readText(formData, "unionValidTo"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Revise os campos.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return { status: "error", message: "Selecione a empresa antes de continuar." };
  }
  if (!workspace.permissions.editEmployees) {
    return { status: "error", message: "Você não tem permissão para alterar funcionários." };
  }

  const { supabase, organization, permissions } = workspace;
  const data = parsed.data;
  const requestedId = readText(formData, "employeeId");
  const values = employeeValues(data);
  if (!permissions.changeStatus) values.status = "active";

  let employeeId = requestedId;
  if (requestedId) {
    const current = await supabase
      .from("employees")
      .select("status")
      .eq("id", requestedId)
      .eq("organization_id", organization.id)
      .maybeSingle();
    if (!current.data) return { status: "error", message: "Funcionário não encontrado." };
    if (!permissions.changeStatus) values.status = current.data.status;
    const updated = await supabase
      .from("employees")
      .update(values)
      .eq("id", requestedId)
      .eq("organization_id", organization.id);
    if (updated.error) return { status: "error", message: databaseMessage(updated.error) };
  } else {
    const created = await supabase
      .from("employees")
      .insert({ ...values, organization_id: organization.id })
      .select("id")
      .single();
    if (created.error || !created.data) {
      return {
        status: "error",
        message: created.error?.code === "23505" ? "Esta matrícula já existe nesta empresa." : "Não foi possível concluir a operação.",
      };
    }
    employeeId = created.data.id;
  }

  const contractTouched =
    data.contractType.length > 0 || data.regime.length > 0 || data.weeklyHours.length > 0 || data.dailyHours.length > 0;
  if (contractTouched) {
    const contract = {
      organization_id: organization.id,
      employee_id: employeeId,
      contract_type: data.contractType,
      regime: data.regime,
      weekly_minutes: hoursToMinutes(data.weeklyHours),
      daily_minutes: hoursToMinutes(data.dailyHours),
      valid_from: data.hireDate,
    };
    const contractId = readText(formData, "contractId");
    const result = contractId
      ? await supabase.from("employee_contracts").update(contract).eq("id", contractId).eq("organization_id", organization.id)
      : await supabase.from("employee_contracts").insert(contract);
    if (result.error) {
      revalidatePath("/funcionarios");
      if (!requestedId) redirect(`/funcionarios/${employeeId}?aviso=contrato`);
      return { status: "error", message: databaseMessage(result.error) };
    }
  }

  if (permissions.readSensitive && onlyDigits(data.cpf).length === 11) {
    const cpf = onlyDigits(data.cpf);
    const current = await supabase.from("employee_cpf").select("id").eq("employee_id", employeeId).maybeSingle();
    const result = current.data
      ? await supabase.from("employee_cpf").update({ cpf }).eq("id", current.data.id)
      : await supabase.from("employee_cpf").insert({ organization_id: organization.id, employee_id: employeeId, cpf });
    if (result.error) {
      revalidatePath("/funcionarios");
      const message = result.error.code === "23505" ? "Este CPF já existe nesta empresa." : databaseMessage(result.error);
      if (!requestedId) redirect(`/funcionarios/${employeeId}?aviso=cpf`);
      return { status: "error", message };
    }
  }

  const wantsUnion = data.unionId.trim().length > 0 || data.newUnionName.length > 0;
  if (permissions.readSensitive && wantsUnion) {
    let unionId = blankToNull(data.unionId);
    if (data.newUnionName.length > 0) {
      if (!permissions.editStructure) {
        if (!requestedId) redirect(`/funcionarios/${employeeId}?aviso=filiacao`);
        return { status: "error", message: "Somente administrador e gestor de RH cadastram sindicato." };
      }
      const createdUnion = await supabase
        .from("unions")
        .insert({ organization_id: organization.id, name: data.newUnionName })
        .select("id")
        .single();
      if (createdUnion.error || !createdUnion.data) {
        if (!requestedId) redirect(`/funcionarios/${employeeId}?aviso=filiacao`);
        return { status: "error", message: "Não foi possível gravar o sindicato." };
      }
      unionId = createdUnion.data.id;
    }
    if (unionId) {
      const membership = {
        organization_id: organization.id,
        employee_id: employeeId,
        union_id: unionId,
        valid_from: data.unionValidFrom,
        valid_to: data.unionValidTo || null,
      };
      const membershipId = readText(formData, "membershipId");
      const result = membershipId
        ? await supabase
            .from("employee_union_memberships")
            .update(membership)
            .eq("id", membershipId)
            .eq("organization_id", organization.id)
        : await supabase.from("employee_union_memberships").insert(membership);
      if (result.error) {
        revalidatePath("/funcionarios");
        if (!requestedId) redirect(`/funcionarios/${employeeId}?aviso=filiacao`);
        return { status: "error", message: databaseMessage(result.error) };
      }
    }
  }

  revalidatePath("/funcionarios");
  revalidatePath(`/funcionarios/${employeeId}`);
  if (!requestedId) redirect(`/funcionarios/${employeeId}?aviso=funcionario`);
  return { status: "success", message: "Funcionário gravado." };
}

export async function importEmployeesAction(_state: ImportState, formData: FormData): Promise<ImportState> {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return { status: "error", message: "Selecione a empresa antes de continuar." };
  }
  if (!workspace.permissions.importEmployees) {
    return { status: "error", message: "Você não tem permissão para importar funcionários." };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Escolha um arquivo CSV ou XLSX." };
  }
  if (file.size > 1_500_000) {
    return { status: "error", message: "O arquivo passa de 1,5 MB. Nada foi gravado." };
  }

  let parsed: Awaited<ReturnType<typeof readSpreadsheet>>;
  try {
    parsed = await readSpreadsheet(file);
  } catch {
    return { status: "error", message: "Não foi possível ler o arquivo. Nada foi gravado." };
  }
  if (parsed.error) return { status: "error", message: `${parsed.error} Nada foi gravado.` };

  const headers = assessImportHeaders("employee", parsed.headers);
  if (!headers.accepted) {
    const issues = [
      ...headers.rejected.map((header) => ({ line: 1, message: `Coluna não permitida: ${header}.` })),
      ...headers.unknown.map((header) => ({ line: 1, message: `Coluna desconhecida: ${header}.` })),
    ];
    return {
      status: "error",
      message: "O arquivo foi recusado. Nenhum funcionário foi gravado.",
      issues,
    };
  }

  const missing = missingRequiredHeaders(parsed.headers);
  if (missing.length > 0) {
    return {
      status: "error",
      message: "O arquivo foi recusado. Nenhum funcionário foi gravado.",
      issues: missing.map((header) => ({ line: 1, message: `Falta a coluna ${header}.` })),
    };
  }

  const cpfs = parsed.rows.map((row) => (row.values.cpf ?? "").replace(/\D/g, "")).filter((value) => value.length === 11);
  const registrations = parsed.rows.map((row) => row.values.matricula?.trim() ?? "").filter((value) => value.length > 0);
  const [lookupNames, existing] = await Promise.all([
    importLookups(workspace.supabase, workspace.organization.id),
    existingIdentifiers(workspace.supabase, workspace.organization.id, cpfs, registrations),
  ]);
  const plan = planEmployeeImport(parsed.rows, {
    ...lookupNames,
    cpfs: existing.cpfs,
    registrations: existing.registrations,
    canChangeStatus: workspace.permissions.changeStatus,
  });

  if (plan.issues.length > 0 || plan.records.length === 0) {
    return {
      status: "error",
      message: "O arquivo foi recusado. Nenhum funcionário foi gravado.",
      issues: plan.issues,
    };
  }

  const payload = plan.records.map((record) => ({
    line: record.line,
    registration: record.registration,
    name: record.name,
    cpf: record.cpf,
    hire_date: record.hireDate,
    job_title: record.jobTitle,
    job_function: record.jobFunction,
    department_id: record.departmentId,
    establishment_id: record.establishmentId,
    category_id: record.categoryId,
    status: record.status,
    contract: record.contract
      ? {
          contract_type: record.contract.contractType,
          regime: record.contract.regime,
          weekly_minutes: record.contract.weeklyMinutes,
          daily_minutes: record.contract.dailyMinutes,
          valid_from: record.contract.validFrom,
        }
      : null,
  }));

  const imported = await workspace.supabase.rpc("import_employee_batch", {
    target_org: workspace.organization.id,
    payload,
  });

  if (imported.error) {
    return {
      status: "error",
      message: databaseMessage(imported.error),
    };
  }

  revalidatePath("/funcionarios");
  return {
    status: "success",
    message: `${imported.data ?? plan.records.length} funcionários gravados.`,
  };
}
