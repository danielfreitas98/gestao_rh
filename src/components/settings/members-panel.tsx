"use client";

import { startTransition, useActionState } from "react";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { inviteMemberAction, revokeInviteAction, revokeMemberAction, updateMemberRoleAction } from "@/modules/companies/application/member-actions";
import { orgRoles, roleLabels, type OrgRole } from "@/modules/companies/domain/access";
import type { OrganizationMember, PendingInvite } from "@/modules/companies/domain/members";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

export function MembersPanel({
  members,
  invites,
  currentUserId,
}: {
  members: OrganizationMember[];
  invites: PendingInvite[];
  currentUserId: string;
}) {
  const [inviteState, invite, invitePending] = useActionState(inviteMemberAction, idleFormState);
  const active = members.filter((member) => member.status === "active");
  const inactive = members.filter((member) => member.status !== "active");

  return (
    <div className="space-y-8">
      <form
        className="grid gap-4 md:grid-cols-[1fr_220px_auto] md:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => invite(data));
        }}
      >
        <div className="md:col-span-3">
          <FormMessage message={inviteState.message} />
        </div>
        <Field id="member-email" label="E-mail">
          <Input id="member-email" name="email" type="email" required maxLength={160} />
        </Field>
        <Field id="member-role" label="Papel">
          <Select id="member-role" name="role" defaultValue="hr_analyst">
            {orgRoles.map((role) => (
              <option key={role} value={role}>
                {roleLabels[role]}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" disabled={invitePending}>
          {invitePending ? "Gravando..." : "Convidar"}
        </Button>
      </form>

      <div className="space-y-3">
        <h2 className="text-lg font-medium">Pessoas com acesso</h2>
        {active.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma pessoa ativa.</p> : null}
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {active.map((member) => (
            <li key={member.membershipId} className="flex flex-wrap items-end justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-medium">{member.fullName || member.email}</p>
                <p className="text-sm text-muted-foreground">{member.email}</p>
              </div>
              <MemberControls member={member} isSelf={member.userId === currentUserId} />
            </li>
          ))}
        </ul>
        {inactive.length > 0 ? (
          <p className="text-sm text-muted-foreground">{inactive.length} acesso(s) revogado(s) nesta empresa.</p>
        ) : null}
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-medium">Convites pendentes</h2>
        {invites.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum convite pendente.</p> : null}
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {invites.map((inviteRow) => (
            <InviteRow key={inviteRow.id} invite={inviteRow} />
          ))}
        </ul>
      </div>
    </div>
  );
}

function MemberControls({ member, isSelf }: { member: OrganizationMember; isSelf: boolean }) {
  const [roleState, updateRole, rolePending] = useActionState(updateMemberRoleAction, idleFormState);
  const [revokeState, revoke, revokePending] = useActionState(revokeMemberAction, idleFormState);

  return (
    <div className="flex flex-wrap items-end gap-2">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(() => updateRole(new FormData(event.currentTarget)));
        }}
      >
        <input type="hidden" name="membershipId" value={member.membershipId} />
        <Field id={`role-${member.membershipId}`} label="Papel">
          <Select id={`role-${member.membershipId}`} name="role" defaultValue={member.role}>
            {orgRoles.map((role) => (
              <option key={role} value={role}>
                {roleLabels[role as OrgRole]}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="outline" disabled={rolePending}>
          Salvar
        </Button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(() => revoke(new FormData(event.currentTarget)));
        }}
      >
        <input type="hidden" name="membershipId" value={member.membershipId} />
        <Button type="submit" variant="outline" disabled={revokePending}>
          {isSelf ? "Revogar meu acesso" : "Revogar"}
        </Button>
      </form>
      <FormMessage message={roleState.message || revokeState.message} />
    </div>
  );
}

function InviteRow({ invite }: { invite: PendingInvite }) {
  const [state, revoke, pending] = useActionState(revokeInviteAction, idleFormState);
  const expires = Number.isNaN(Date.parse(invite.expiresAt)) ? invite.expiresAt : dateFormatter.format(new Date(invite.expiresAt));

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div>
        <p className="text-sm font-medium">{invite.email}</p>
        <p className="text-sm text-muted-foreground">
          {roleLabels[invite.role]} · vence em {expires}
        </p>
        <FormMessage message={state.message} />
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(() => revoke(new FormData(event.currentTarget)));
        }}
      >
        <input type="hidden" name="inviteId" value={invite.id} />
        <Button type="submit" variant="outline" disabled={pending}>
          Revogar convite
        </Button>
      </form>
    </li>
  );
}
