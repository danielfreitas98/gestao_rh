-- Fase 1. Conta de acesso.
-- Dado pessoal comum: nome. O e-mail permanece em auth.users.
-- CPF, filiação sindical e dado de saúde não entram nesta tabela.
-- A empresa cliente é a controladora. A plataforma é operadora.

create schema if not exists private;

revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_full_name_length check (
    full_name is null or char_length(btrim(full_name)) between 2 and 160
  )
);

comment on table public.profiles is
  'Conta do usuário. Somente o nome. Sem CPF, sem e-mail duplicado e sem dado sensível.';

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  given_name text;
begin
  given_name := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 160), '');
  if given_name is not null and char_length(given_name) < 2 then
    given_name := null;
  end if;

  insert into public.profiles (id, full_name)
  values (new.id, given_name);

  return new;
end;
$$;

create or replace function private.protect_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  return new;
end;
$$;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.protect_profile_columns() from public, anon, authenticated;
revoke all on function private.set_updated_at() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function private.handle_new_user();

create trigger profiles_protect_columns
  before update on public.profiles
  for each row
  execute function private.protect_profile_columns();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function private.set_updated_at();

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon;
grant select, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles to service_role;

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
