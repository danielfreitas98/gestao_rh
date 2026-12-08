import "server-only";

import { safeNextPath } from "@/lib/http/safe-path";
import { createClient } from "@/lib/supabase/server";

type SessionClient = Awaited<ReturnType<typeof createClient>>;

/** Sem vínculo ativo, a pessoa vai cadastrar a empresa. Com vínculo, entra no início. */
export async function homeForSession(requested: string | null, supabase?: SessionClient) {
  const path = safeNextPath(requested);
  if (path !== "/dashboard") return path;

  try {
    const client = supabase ?? (await createClient());
    const { data } = await client.auth.getUser();
    if (!data.user) return "/dashboard";
    await client.rpc("accept_pending_invites");
    const memberships = await client
      .from("organization_users")
      .select("organization_id")
      .eq("user_id", data.user.id)
      .eq("status", "active");
    if (memberships.error) return "/dashboard";
    if ((memberships.data ?? []).length === 0) return "/empresa";
    return "/dashboard";
  } catch {
    return "/dashboard";
  }
}
