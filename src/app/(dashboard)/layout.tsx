import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!getPublicEnv().ok) redirect("/login");

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");

  const name =
    typeof data.user.user_metadata.full_name === "string" && data.user.user_metadata.full_name
      ? data.user.user_metadata.full_name
      : "Conta sem nome";

  return (
    <AppShell name={name} email={data.user.email ?? ""}>
      {children}
    </AppShell>
  );
}
