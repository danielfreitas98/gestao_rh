"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fieldErrorsFrom, onlyDigits, readText, type FormState } from "@/lib/forms/state";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import {
  categorySchema,
  departmentSchema,
  establishmentSchema,
  organizationSchema,
} from "@/modules/companies/domain/schemas";

const missingCompany: FormState = {
  status: "error",
  message: "Selecione a empresa antes de continuar.",
};

function blankToNull(value: string) {
  const text = value.trim();
  return text.length === 0 ? null : text;
}

async function editableWorkspace() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions) {
    return { workspace: null, state: { status: "error", message: "Selecione a empresa antes de continuar." } as FormState };
  }
  if (!workspace.permissions.editStructure) {
    return {
      workspace: null,
      state: { status: "error", message: "Somente administrador e gestor de RH editam a empresa." } as FormState,
    };
  }
  return { workspace, state: null };
}

export async function setActiveOrganizationAction(formData: FormData) {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready") redirect("/empresa");

  const organizationId = readText(formData, "organizationId");
  const membership = workspace.memberships.find((item) => item.organizationId === organizationId);
  if (!membership) redirect("/empresa");

  await workspace.supabase
    .from("profiles")
    .update({ active_organization_id: organizationId })
    .eq("id", workspace.userId);

  revalidatePath("/", "layout");
  redirect("/empresa");
}

export async function saveOrganizationAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = organizationSchema.safeParse({
    legalName: readText(formData, "legalName"),
    tradeName: readText(formData, "tradeName"),
    cnpj: readText(formData, "cnpj"),
    cnae: readText(formData, "cnae"),
    street: readText(formData, "street"),
    streetNumber: readText(formData, "streetNumber"),
    district: readText(formData, "district"),
    city: readText(formData, "city"),
    state: readText(formData, "state"),
    postalCode: readText(formData, "postalCode"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Revise os campos.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready") return { status: "error", message: "Não foi possível concluir a operação." };

  const values = {
    legal_name: parsed.data.legalName,
    trade_name: blankToNull(parsed.data.tradeName),
    cnpj: onlyDigits(parsed.data.cnpj),
    cnae: blankToNull(parsed.data.cnae),
    street: blankToNull(parsed.data.street),
    street_number: blankToNull(parsed.data.streetNumber),
    district: blankToNull(parsed.data.district),
    city: blankToNull(parsed.data.city),
    state: blankToNull(parsed.data.state.toUpperCase()),
    postal_code: blankToNull(onlyDigits(parsed.data.postalCode)),
  };

  if (!workspace.organization) {
    const created = await workspace.supabase.from("organizations").insert(values).select("id").single();
    if (created.error || !created.data) {
      return {
        status: "error",
        message: created.error?.code === "23505" ? "Este CNPJ já está cadastrado." : "Não foi possível concluir a operação.",
      };
    }
    await workspace.supabase
      .from("profiles")
      .update({ active_organization_id: created.data.id })
      .eq("id", workspace.userId);
    revalidatePath("/", "layout");
    redirect("/empresa");
  }

  if (!workspace.permissions?.editStructure) {
    return { status: "error", message: "Somente administrador e gestor de RH editam a empresa." };
  }

  const updated = await workspace.supabase
    .from("organizations")
    .update(values)
    .eq("id", workspace.organization.id);
  if (updated.error) {
    return {
      status: "error",
      message: updated.error.code === "23505" ? "Este CNPJ já está cadastrado." : databaseMessage(updated.error),
    };
  }

  revalidatePath("/empresa");
  return { status: "success", message: "Empresa gravada." };
}

export async function saveEstablishmentAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = establishmentSchema.safeParse({
    name: readText(formData, "name"),
    cnpj: readText(formData, "cnpj"),
    city: readText(formData, "city"),
    state: readText(formData, "state"),
    timezone: readText(formData, "timezone"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Revise os campos.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const gate = await editableWorkspace();
  if (!gate.workspace?.organization) return gate.state ?? missingCompany;
  const { supabase, organization } = gate.workspace;
  const values = {
    organization_id: organization.id,
    name: parsed.data.name,
    cnpj: blankToNull(onlyDigits(parsed.data.cnpj)),
    city: blankToNull(parsed.data.city),
    state: blankToNull(parsed.data.state.toUpperCase()),
    timezone: parsed.data.timezone,
  };
  const establishmentId = readText(formData, "establishmentId");
  const result = establishmentId
    ? await supabase.from("establishments").update(values).eq("id", establishmentId).eq("organization_id", organization.id)
    : await supabase.from("establishments").insert(values);

  if (result.error) {
    return {
      status: "error",
      message: result.error.code === "23505" ? "Este CNPJ de estabelecimento já está cadastrado." : databaseMessage(result.error),
    };
  }

  revalidatePath("/empresa");
  revalidatePath("/funcionarios");
  return { status: "success", message: "Estabelecimento gravado." };
}

export async function saveDepartmentAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = departmentSchema.safeParse({
    name: readText(formData, "name"),
    establishmentId: readText(formData, "establishmentId"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Revise os campos.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const gate = await editableWorkspace();
  if (!gate.workspace?.organization) return gate.state ?? missingCompany;
  const { supabase, organization } = gate.workspace;
  const values = {
    organization_id: organization.id,
    name: parsed.data.name,
    establishment_id: blankToNull(parsed.data.establishmentId),
  };
  const departmentId = readText(formData, "departmentId");
  const result = departmentId
    ? await supabase.from("departments").update(values).eq("id", departmentId).eq("organization_id", organization.id)
    : await supabase.from("departments").insert(values);

  if (result.error) return { status: "error", message: databaseMessage(result.error) };
  revalidatePath("/empresa");
  revalidatePath("/funcionarios");
  return { status: "success", message: "Departamento gravado." };
}

export async function saveCategoryAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = categorySchema.safeParse({ name: readText(formData, "name") });
  if (!parsed.success) {
    return { status: "error", message: "Revise os campos.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const gate = await editableWorkspace();
  if (!gate.workspace?.organization) return gate.state ?? missingCompany;
  const { supabase, organization } = gate.workspace;
  const categoryId = readText(formData, "categoryId");
  const values = { organization_id: organization.id, name: parsed.data.name };
  const result = categoryId
    ? await supabase.from("employee_categories").update(values).eq("id", categoryId).eq("organization_id", organization.id)
    : await supabase.from("employee_categories").insert(values);

  if (result.error) {
    return {
      status: "error",
      message: result.error.code === "23505" ? "Esta categoria já existe." : databaseMessage(result.error),
    };
  }

  revalidatePath("/empresa");
  return { status: "success", message: "Categoria gravada." };
}
