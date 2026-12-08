-- Convite por e-mail. Quem já tem conta entra na empresa; quem não tem fica pendente
-- até o próximo login com o mesmo e-mail. Administrador e gestor gerenciam o acesso.
-- O último administrador ativo não pode ser rebaixado nem revogado.

create table public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  role text not null,
  status text not null default 'pending',
  invited_by uuid not null default auth.uid(),
  accepted_by uuid,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_invites_email_check check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint organization_invites_role_check check (
    role in ('company_admin', 'hr_manager', 'hr_analyst', 'viewer')
  ),
  constraint organization_invites_status_check check (status in ('pending', 'accepted', 'revoked'))
);

create unique index organization_invites_one_pending
  on public.organization_invites (organization_id, email)
  where status = 'pending';

create index organization_invites_email_idx
  on public.organization_invites (email)
  where status = 'pending';

comment on table public.organization_invites is
  'Convite pelo e-mail da conta. Não envia mensagem; o aceite ocorre no login.';

create or replace function private.guard_organization_member()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.user_id is distinct from old.user_id
  ) then
    raise exception 'organization is immutable';
  end if;

  if tg_op = 'DELETE'
     and old.role = 'company_admin'
     and old.status = 'active'
     and not exists (
       select 1
       from public.organization_users
       where organization_id = old.organization_id
         and role = 'company_admin'
         and status = 'active'
         and id <> old.id
     )
  then
    raise exception 'last company admin is protected';
  end if;

  if tg_op = 'UPDATE'
     and old.role = 'company_admin'
     and old.status = 'active'
     and (new.role <> 'company_admin' or new.status <> 'active')
     and not exists (
       select 1
       from public.organization_users
       where organization_id = old.organization_id
         and role = 'company_admin'
         and status = 'active'
         and id <> old.id
     )
  then
    raise exception 'last company admin is protected';
  end if;

  return coalesce(new, old);
end;
$$;

create or replace function private.guard_organization_invite()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op <> 'UPDATE' then
    return coalesce(new, old);
  end if;
  if new.organization_id is distinct from old.organization_id or new.email is distinct from old.email then
    raise exception 'invite change is restricted';
  end if;
  if old.status = 'pending' and new.status = 'pending'
     and private.has_role(new.organization_id, array['company_admin', 'hr_manager'])
  then
    return new;
  end if;
  if old.status = 'pending' and new.status = 'revoked' then
    return new;
  end if;
  if old.status = 'pending' and new.status = 'accepted' and (
    new.accepted_by = auth.uid()
    or private.has_role(new.organization_id, array['company_admin', 'hr_manager'])
  ) then
    return new;
  end if;
  raise exception 'invite change is restricted';
end;
$$;

create or replace function public.invite_organization_member(
  target_org uuid,
  target_email text,
  target_role text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized text;
  existing_user uuid;
  actor uuid;
begin
  actor := auth.uid();
  if actor is null or not private.has_role(target_org, array['company_admin', 'hr_manager']) then
    raise exception 'member invite is restricted';
  end if;
  if target_role not in ('company_admin', 'hr_manager', 'hr_analyst', 'viewer') then
    raise exception 'member role is invalid';
  end if;

  normalized := lower(btrim(coalesce(target_email, '')));
  if normalized !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'member email is invalid';
  end if;

  select id into existing_user
  from auth.users
  where lower(email) = normalized
  limit 1;

  if existing_user is not null then
    insert into public.organization_users (organization_id, user_id, role, status)
    values (target_org, existing_user, target_role, 'active')
    on conflict on constraint organization_users_unique do update
      set role = excluded.role,
          status = 'active',
          updated_at = now();
    update public.organization_invites
      set status = 'accepted',
          accepted_by = existing_user,
          updated_at = now()
      where organization_id = target_org
        and email = normalized
        and status = 'pending';
    return 'linked';
  end if;

  insert into public.organization_invites (organization_id, email, role, status, invited_by, expires_at)
  values (target_org, normalized, target_role, 'pending', actor, now() + interval '14 days')
  on conflict (organization_id, email) where status = 'pending' do update
    set role = excluded.role,
        invited_by = excluded.invited_by,
        expires_at = excluded.expires_at,
        updated_at = now();

  return 'invited';
end;
$$;

create or replace function public.accept_pending_invites()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid;
  actor_email text;
  invite record;
  accepted integer := 0;
begin
  actor := auth.uid();
  if actor is null then
    return 0;
  end if;

  select lower(email) into actor_email from auth.users where id = actor;
  if actor_email is null then
    return 0;
  end if;

  for invite in
    select id, organization_id, role
    from public.organization_invites
    where email = actor_email
      and status = 'pending'
      and expires_at > now()
  loop
    insert into public.organization_users (organization_id, user_id, role, status)
    values (invite.organization_id, actor, invite.role, 'active')
    on conflict on constraint organization_users_unique do update
      set role = excluded.role,
          status = 'active',
          updated_at = now();

    update public.organization_invites
      set status = 'accepted',
          accepted_by = actor,
          updated_at = now()
      where id = invite.id;

    accepted := accepted + 1;
  end loop;

  return accepted;
end;
$$;

create or replace function public.list_organization_members(target_org uuid)
returns table (
  membership_id uuid,
  user_id uuid,
  email text,
  full_name text,
  role text,
  status text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not private.has_role(target_org, array['company_admin', 'hr_manager']) then
    raise exception 'member list is restricted';
  end if;

  return query
  select
    members.id,
    members.user_id,
    users.email::text,
    profiles.full_name,
    members.role,
    members.status
  from public.organization_users as members
  join auth.users as users on users.id = members.user_id
  left join public.profiles as profiles on profiles.id = members.user_id
  where members.organization_id = target_org
  order by members.status, profiles.full_name nulls last, users.email;
end;
$$;

revoke all on function private.guard_organization_member() from public, anon;
revoke all on function private.guard_organization_invite() from public, anon;
revoke all on function public.invite_organization_member(uuid, text, text) from public, anon;
revoke all on function public.accept_pending_invites() from public, anon;
revoke all on function public.list_organization_members(uuid) from public, anon;

grant execute on function private.guard_organization_member() to authenticated;
grant execute on function private.guard_organization_invite() to authenticated;
grant execute on function public.invite_organization_member(uuid, text, text) to authenticated;
grant execute on function public.accept_pending_invites() to authenticated;
grant execute on function public.list_organization_members(uuid) to authenticated;

-- O primeiro administrador nasce no BEFORE INSERT da empresa. A auditoria desse
-- vínculo só pode conferir a empresa no fim do comando, como a própria chave do vínculo.
alter table public.audit_logs drop constraint audit_logs_organization_id_fkey;
alter table public.audit_logs
  add constraint audit_logs_organization_id_fkey
  foreign key (organization_id) references public.organizations (id) on delete cascade
  deferrable initially deferred;

create trigger organization_users_guard_member
  before update or delete on public.organization_users
  for each row
  execute function private.guard_organization_member();

create trigger organization_users_audit
  after insert or update or delete on public.organization_users
  for each row
  execute function private.write_audit();

create trigger organization_invites_guard
  before update on public.organization_invites
  for each row
  execute function private.guard_organization_invite();

alter table public.organization_invites enable row level security;
alter table public.organization_invites force row level security;

revoke all on table public.organization_invites from public, anon;
grant select, insert, update, delete on table public.organization_invites to service_role;
grant select, update on table public.organization_invites to authenticated;

drop policy organization_users_insert on public.organization_users;
drop policy organization_users_update on public.organization_users;
drop policy organization_users_delete on public.organization_users;

create policy organization_users_insert
  on public.organization_users
  for insert
  to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy organization_users_update
  on public.organization_users
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy organization_users_delete
  on public.organization_users
  for delete
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy organization_invites_select
  on public.organization_invites
  for select
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy organization_invites_update
  on public.organization_invites
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));
