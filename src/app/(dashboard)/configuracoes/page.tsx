import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/auth/profile-form";
import { SettingsNav } from "@/components/settings/settings-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { loadWorkspace } from "@/modules/companies/data/workspace";

export default async function SettingsPage() {
  if (!getPublicEnv().ok) redirect("/login");

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return null;

  const profile = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  const metadataName =
    typeof user.user_metadata.full_name === "string" ? user.user_metadata.full_name : "";
  const fullName = profile.data?.full_name || metadataName;
  const workspace = await loadWorkspace();
  const canManage = workspace.status === "ready" && Boolean(workspace.permissions?.manageMembers);

  return (
    <div className="space-y-6">
      <SettingsNav current="conta" canManage={canManage} />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Conta</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          O nome fica em profiles. O e-mail fica só na autenticação.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Perfil</CardTitle>
        </CardHeader>
        <CardContent>
          {profile.error && (profile.error.code === "42P01" || profile.error.code === "PGRST205") ? (
            <p className="mb-4 text-sm">
              A tabela de perfil ainda não existe. Aplique a migration antes de salvar.
            </p>
          ) : null}
          <ProfileForm fullName={fullName} email={user.email ?? ""} />
        </CardContent>
      </Card>
    </div>
  );
}
