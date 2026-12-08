import { redirect } from "next/navigation";
import { OrganizationPicker } from "@/components/company/organization-picker";
import { MembersPanel } from "@/components/settings/members-panel";
import { SettingsNav } from "@/components/settings/settings-nav";
import { databaseMessage, loadWorkspace } from "@/modules/companies/data/workspace";
import { isMemberSchemaMissing, listMembers, listPendingInvites } from "@/modules/companies/data/members";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status === "unavailable") return <p className="text-sm">Não foi possível ler os usuários.</p>;
  if (!workspace.organization || !workspace.permissions) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Usuários</h1>
        {workspace.memberships.length > 0 ? <OrganizationPicker memberships={workspace.memberships} /> : <p className="text-sm">Cadastre a empresa antes de convidar pessoas.</p>}
      </div>
    );
  }
  if (!workspace.permissions.manageMembers) {
    return (
      <div className="space-y-4">
        <SettingsNav current="usuarios" canManage={false} />
        <h1 className="text-2xl font-semibold tracking-tight">Usuários</h1>
        <p className="text-sm">Somente administrador e gestor de RH gerenciam o acesso.</p>
      </div>
    );
  }

  const [members, invites] = await Promise.all([
    listMembers(workspace.supabase, workspace.organization.id),
    listPendingInvites(workspace.supabase, workspace.organization.id),
  ]);
  const error = members.error ?? invites.error;
  if (error && isMemberSchemaMissing(error)) {
    return <p className="text-sm">Aplique a migration de usuários no Supabase antes de continuar.</p>;
  }
  if (error) return <p className="text-sm">{databaseMessage(error)}</p>;

  return (
    <div className="space-y-6">
      <SettingsNav current="usuarios" canManage />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Usuários</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          O convite não envia e-mail. Se a conta já existe, a pessoa entra agora. Se não existe, o vínculo acontece no próximo login com esse e-mail.
        </p>
      </div>
      <MembersPanel members={members.members} invites={invites.invites} currentUserId={workspace.userId} />
    </div>
  );
}
