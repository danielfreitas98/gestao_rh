import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { isOrgRole } from "@/modules/companies/domain/access";
import type { OrganizationMember, PendingInvite } from "@/modules/companies/domain/members";

type Client = Awaited<ReturnType<typeof createClient>>;

export type { OrganizationMember, PendingInvite };

export function isMemberSchemaMissing(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202" || error.code === "42883";
}

export async function listMembers(supabase: Client, organizationId: string) {
  const listed = await supabase.rpc("list_organization_members", { target_org: organizationId });
  if (listed.error) return { members: [] as OrganizationMember[], error: listed.error };

  const members = ((listed.data ?? []) as {
    membership_id: string;
    user_id: string;
    email: string;
    full_name: string | null;
    role: string;
    status: string;
  }[]).flatMap((record) => {
    if (!isOrgRole(record.role)) return [];
    return [{
      membershipId: record.membership_id,
      userId: record.user_id,
      email: record.email,
      fullName: record.full_name,
      role: record.role,
      status: record.status,
    }];
  });

  return { members, error: null };
}

export async function listPendingInvites(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("organization_invites")
    .select("id, email, role, expires_at")
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("email");

  if (listed.error) return { invites: [] as PendingInvite[], error: listed.error };

  const invites = (listed.data ?? []).flatMap((row) => {
    if (!isOrgRole(row.role)) return [];
    return [{ id: row.id as string, email: row.email as string, role: row.role, expiresAt: row.expires_at as string }];
  });

  return { invites, error: null };
}
