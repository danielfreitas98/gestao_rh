"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readText, type FormState } from "@/lib/forms/state";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import { orgRoles } from "@/modules/companies/domain/access";

const inviteSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Informe um e-mail válido.")
    .max(160),
  role: z.enum(orgRoles),
});

async function managingWorkspace() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions?.manageMembers) {
    return { workspace: null, state: { status: "error", message: "Você não tem permissão para gerenciar usuários." } as FormState };
  }
  return { workspace, state: null };
}

export async function inviteMemberAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = inviteSchema.safeParse({
    email: readText(formData, "email"),
    role: readText(formData, "role"),
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revise o convite." };

  const gate = await managingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const invited = await gate.workspace.supabase.rpc("invite_organization_member", {
    target_org: gate.workspace.organization.id,
    target_email: parsed.data.email,
    target_role: parsed.data.role,
  });
  if (invited.error) return { status: "error", message: databaseMessage(invited.error) };

  revalidatePath("/configuracoes/usuarios");
  return {
    status: "success",
    message:
      invited.data === "linked"
        ? "Esta conta já existia e foi vinculada à empresa."
        : "Convite registrado. A pessoa entra no próximo login com este e-mail.",
  };
}

export async function updateMemberRoleAction(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = inviteSchema.shape.role.safeParse(readText(formData, "role"));
  const membershipId = readText(formData, "membershipId");
  if (!parsed.success || !membershipId) return { status: "error", message: "Escolha um papel da empresa." };

  const gate = await managingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const updated = await gate.workspace.supabase
    .from("organization_users")
    .update({ role: parsed.data, updated_at: new Date().toISOString() })
    .eq("id", membershipId)
    .eq("organization_id", gate.workspace.organization.id);
  if (updated.error) return { status: "error", message: databaseMessage(updated.error) };

  revalidatePath("/configuracoes/usuarios");
  return { status: "success", message: "Papel atualizado." };
}

export async function revokeMemberAction(_state: FormState, formData: FormData): Promise<FormState> {
  const membershipId = readText(formData, "membershipId");
  if (!membershipId) return { status: "error", message: "Não foi possível revogar o acesso." };

  const gate = await managingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const revoked = await gate.workspace.supabase
    .from("organization_users")
    .update({ status: "inactive", updated_at: new Date().toISOString() })
    .eq("id", membershipId)
    .eq("organization_id", gate.workspace.organization.id)
    .eq("status", "active");
  if (revoked.error) return { status: "error", message: databaseMessage(revoked.error) };

  revalidatePath("/configuracoes/usuarios");
  return { status: "success", message: "Acesso revogado." };
}

export async function revokeInviteAction(_state: FormState, formData: FormData): Promise<FormState> {
  const inviteId = readText(formData, "inviteId");
  if (!inviteId) return { status: "error", message: "Não foi possível revogar o convite." };

  const gate = await managingWorkspace();
  if (!gate.workspace || !gate.workspace.organization) return gate.state ?? { status: "error", message: "Selecione a empresa antes de continuar." };

  const revoked = await gate.workspace.supabase
    .from("organization_invites")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("id", inviteId)
    .eq("organization_id", gate.workspace.organization.id)
    .eq("status", "pending");
  if (revoked.error) return { status: "error", message: databaseMessage(revoked.error) };

  revalidatePath("/configuracoes/usuarios");
  return { status: "success", message: "Convite revogado." };
}
