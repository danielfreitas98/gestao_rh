-- Fase 2. Empresa, estrutura e vínculos.
-- Decisões aprovadas:
--   administrador e gestor de RH editam empresa, estabelecimento e departamento;
--   analista edita funcionário e contrato, sem mudar a situação do vínculo e sem publicar escala;
--   visualizador não lê CPF nem filiação sindical;
--   CPF duplicado não entra por importação. A unicidade também vale no banco.
-- Dado de saúde, observação livre e data de nascimento não têm coluna.

alter table public.profiles
  add column active_organization_id uuid;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null,
  trade_name text,
  cnpj text not null,
  cnae text,
  street text,
  street_number text,
  complement text,
  district text,
  city text,
  state text,
  postal_code text,
  status text not null default 'active',
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_legal_name_length check (char_length(btrim(legal_name)) between 2 and 200),
  constraint organizations_cnpj_digits check (cnpj ~ '^[0-9]{14}$'),
  constraint organizations_state_length check (state is null or char_length(state) = 2),
  constraint organizations_status_check check (status in ('active', 'archived')),
  constraint organizations_cnpj_unique unique (cnpj)
);

create table public.organization_users (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade deferrable initially deferred,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_users_role_check check (
    role in ('company_admin', 'hr_manager', 'hr_analyst', 'viewer')
  ),
  constraint organization_users_status_check check (status in ('active', 'inactive')),
  constraint organization_users_unique unique (organization_id, user_id)
);

-- Volátil de propósito: função estável não vê o vínculo gravado no mesmo comando.
create or replace function private.user_role(target_org uuid)
returns text
language sql
volatile
security definer
set search_path = public
as $$
  select role
  from public.organization_users
  where organization_id = target_org
    and user_id = auth.uid()
    and status = 'active'
  limit 1
$$;

create or replace function private.is_member(target_org uuid)
returns boolean
language sql
volatile
security definer
set search_path = public
as $$
  select private.user_role(target_org) is not null
$$;

create or replace function private.has_role(target_org uuid, allowed text[])
returns boolean
language sql
volatile
security definer
set search_path = public
as $$
  select private.user_role(target_org) = any (allowed)
$$;

revoke all on function private.user_role(uuid) from public, anon;
revoke all on function private.is_member(uuid) from public, anon;
revoke all on function private.has_role(uuid, text[]) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.user_role(uuid) to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.has_role(uuid, text[]) to authenticated;

alter table public.profiles
  add constraint profiles_active_organization_fk
  foreign key (active_organization_id) references public.organizations (id);

create table public.cost_centers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cost_centers_code_unique unique (organization_id, code),
  constraint cost_centers_name_length check (char_length(btrim(name)) between 2 and 160)
);

create table public.establishments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  cnpj text,
  city text,
  state text,
  timezone text not null default 'America/Sao_Paulo',
  operating_hours jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint establishments_name_length check (char_length(btrim(name)) between 2 and 160),
  constraint establishments_cnpj_digits check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  constraint establishments_state_length check (state is null or char_length(state) = 2),
  constraint establishments_timezone_length check (char_length(btrim(timezone)) between 3 and 64),
  constraint establishments_status_check check (status in ('active', 'archived'))
);

create unique index establishments_cnpj_unique
  on public.establishments (cnpj)
  where cnpj is not null;

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  establishment_id uuid references public.establishments (id),
  cost_center_id uuid references public.cost_centers (id),
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint departments_name_length check (char_length(btrim(name)) between 2 and 160)
);

create table public.employee_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  external_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_categories_name_unique unique (organization_id, name)
);

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  establishment_id uuid references public.establishments (id),
  department_id uuid references public.departments (id),
  category_id uuid references public.employee_categories (id),
  registration text not null,
  name text not null,
  hire_date date not null,
  job_title text,
  job_function text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employees_registration_unique unique (organization_id, registration),
  constraint employees_name_length check (char_length(btrim(name)) between 2 and 200),
  constraint employees_status_check check (status in ('active', 'leave', 'terminated'))
);

comment on table public.employees is
  'Vínculo sem CPF, sem filiação e sem dado de saúde. CPF fica em employee_cpf.';

create table public.employee_cpf (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null unique references public.employees (id) on delete cascade,
  cpf text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_cpf_digits check (cpf ~ '^[0-9]{11}$'),
  constraint employee_cpf_unique unique (organization_id, cpf)
);

comment on table public.employee_cpf is
  'CPF do vínculo. Leitura restrita a administrador, gestor de RH e analista.';

create table public.unions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  cnpj text,
  external_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint unions_cnpj_digits check (cnpj is null or cnpj ~ '^[0-9]{14}$')
);

create table public.employee_union_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  union_id uuid not null references public.unions (id),
  valid_from date not null,
  valid_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_union_memberships_period check (valid_to is null or valid_to >= valid_from)
);

comment on table public.employee_union_memberships is
  'Filiação sindical, dado sensível. Fora da ficha geral e fora do visualizador.';

create table public.employee_contracts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  contract_type text not null,
  regime text not null,
  weekly_minutes integer not null,
  daily_minutes integer not null,
  valid_from date not null,
  valid_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_contracts_period check (valid_to is null or valid_to >= valid_from),
  constraint employee_contracts_minutes check (weekly_minutes >= 0 and daily_minutes >= 0),
  constraint employee_contracts_type_length check (char_length(btrim(contract_type)) between 1 and 80),
  constraint employee_contracts_regime_length check (char_length(btrim(regime)) between 1 and 80)
);

create table public.employee_restrictions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  weekday smallint not null,
  start_local time not null,
  end_local time not null,
  valid_from date not null,
  valid_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_restrictions_weekday check (weekday between 0 and 6),
  constraint employee_restrictions_period check (valid_to is null or valid_to >= valid_from)
);

comment on table public.employee_restrictions is
  'Disponibilidade sem motivo clínico e sem observação livre.';

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  table_name text not null,
  record_id uuid not null,
  actor_id uuid,
  action text not null,
  diff jsonb not null,
  changed_at timestamptz not null default now(),
  constraint audit_logs_action_check check (action in ('insert', 'update', 'delete'))
);

create index organization_users_user_idx on public.organization_users (user_id);
create index establishments_org_idx on public.establishments (organization_id);
create index departments_org_idx on public.departments (organization_id);
create index employees_org_idx on public.employees (organization_id);
create index employee_contracts_employee_idx on public.employee_contracts (employee_id, valid_from);
create index audit_logs_org_idx on public.audit_logs (organization_id, changed_at);

create or replace function private.add_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.organization_users (organization_id, user_id, role, status)
  values (new.id, new.created_by, 'company_admin', 'active');
  return new;
end;
$$;

create or replace function private.guard_active_organization()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op is null then
    raise exception 'trigger only';
  end if;

  if new.active_organization_id is not null
     and not private.is_member(new.active_organization_id) then
    raise exception 'active organization requires membership';
  end if;

  return new;
end;
$$;

create or replace function private.guard_employee_status()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  actor text;
begin
  actor := private.user_role(new.organization_id);

  if actor = 'hr_analyst' and (
    (tg_op = 'INSERT' and new.status is distinct from 'active')
    or (tg_op = 'UPDATE' and new.status is distinct from old.status)
  ) then
    raise exception 'employment status change is restricted';
  end if;

  if tg_op = 'UPDATE' and new.organization_id is distinct from old.organization_id then
    raise exception 'organization is immutable';
  end if;

  return new;
end;
$$;

create or replace function private.guard_same_organization()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  linked uuid;
begin
  if tg_op = 'UPDATE' and new.organization_id is distinct from old.organization_id then
    raise exception 'organization is immutable';
  end if;

  if tg_table_name = 'departments' then
    if new.establishment_id is not null then
      select organization_id into linked from public.establishments where id = new.establishment_id;
      if linked is distinct from new.organization_id then
        raise exception 'establishment is outside the organization';
      end if;
    end if;
    if new.cost_center_id is not null then
      select organization_id into linked from public.cost_centers where id = new.cost_center_id;
      if linked is distinct from new.organization_id then
        raise exception 'cost center is outside the organization';
      end if;
    end if;
  elsif tg_table_name = 'employees' then
    if new.establishment_id is not null then
      select organization_id into linked from public.establishments where id = new.establishment_id;
      if linked is distinct from new.organization_id then
        raise exception 'establishment is outside the organization';
      end if;
    end if;
    if new.department_id is not null then
      select organization_id into linked from public.departments where id = new.department_id;
      if linked is distinct from new.organization_id then
        raise exception 'department is outside the organization';
      end if;
    end if;
    if new.category_id is not null then
      select organization_id into linked from public.employee_categories where id = new.category_id;
      if linked is distinct from new.organization_id then
        raise exception 'category is outside the organization';
      end if;
    end if;
  else
    select organization_id into linked from public.employees where id = new.employee_id;
    if linked is distinct from new.organization_id then
      raise exception 'employee is outside the organization';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.guard_contract_overlap()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.employee_contracts existing
    where existing.employee_id = new.employee_id
      and existing.id is distinct from new.id
      and daterange(existing.valid_from, coalesce(existing.valid_to, 'infinity'::date), '[)')
          && daterange(new.valid_from, coalesce(new.valid_to, 'infinity'::date), '[)')
  ) then
    raise exception 'overlapping contract';
  end if;

  return new;
end;
$$;

create or replace function private.write_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  org_id uuid;
  record_id uuid;
  payload jsonb;
begin
  if tg_op is null then
    raise exception 'trigger only';
  end if;

  if tg_table_name = 'organizations' then
    org_id := coalesce(new.id, old.id);
  else
    org_id := coalesce(new.organization_id, old.organization_id);
  end if;

  record_id := coalesce(new.id, old.id);

  if tg_table_name in ('employee_cpf', 'employee_union_memberships') then
    payload := jsonb_build_object('redacted', true);
  elsif tg_op = 'DELETE' then
    payload := jsonb_build_object('old', to_jsonb(old));
  elsif tg_op = 'INSERT' then
    payload := jsonb_build_object('new', to_jsonb(new));
  else
    payload := jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new));
  end if;

  insert into public.audit_logs (organization_id, table_name, record_id, actor_id, action, diff)
  values (org_id, tg_table_name, record_id, auth.uid(), lower(tg_op), payload);

  return coalesce(new, old);
end;
$$;

revoke all on function private.add_creator_as_admin() from public, anon, authenticated;
revoke all on function private.guard_active_organization() from public, anon;
revoke all on function private.guard_employee_status() from public, anon;
revoke all on function private.guard_same_organization() from public, anon;
revoke all on function private.guard_contract_overlap() from public, anon;
revoke all on function private.write_audit() from public, anon;
grant execute on function private.guard_active_organization() to authenticated;
grant execute on function private.guard_employee_status() to authenticated;
grant execute on function private.guard_same_organization() to authenticated;
grant execute on function private.guard_contract_overlap() to authenticated;
grant execute on function private.write_audit() to authenticated;

create trigger organizations_add_admin
  before insert on public.organizations
  for each row
  execute function private.add_creator_as_admin();

create trigger profiles_guard_active_organization
  before update on public.profiles
  for each row
  execute function private.guard_active_organization();

create trigger employees_guard_status
  before insert or update on public.employees
  for each row
  execute function private.guard_employee_status();

create trigger departments_same_organization
  before insert or update on public.departments
  for each row
  execute function private.guard_same_organization();

create trigger employees_same_organization
  before insert or update on public.employees
  for each row
  execute function private.guard_same_organization();

create trigger employee_cpf_same_organization
  before insert or update on public.employee_cpf
  for each row
  execute function private.guard_same_organization();

create trigger employee_contracts_same_organization
  before insert or update on public.employee_contracts
  for each row
  execute function private.guard_same_organization();

create trigger employee_contracts_overlap
  before insert or update on public.employee_contracts
  for each row
  execute function private.guard_contract_overlap();

create trigger employee_restrictions_same_organization
  before insert or update on public.employee_restrictions
  for each row
  execute function private.guard_same_organization();

create trigger employee_union_memberships_same_organization
  before insert or update on public.employee_union_memberships
  for each row
  execute function private.guard_same_organization();

create trigger organizations_touch
  before update on public.organizations
  for each row
  execute function private.set_updated_at();

create trigger organization_users_touch
  before update on public.organization_users
  for each row
  execute function private.set_updated_at();

create trigger establishments_touch
  before update on public.establishments
  for each row
  execute function private.set_updated_at();

create trigger departments_touch
  before update on public.departments
  for each row
  execute function private.set_updated_at();

create trigger employees_touch
  before update on public.employees
  for each row
  execute function private.set_updated_at();

create trigger employee_contracts_touch
  before update on public.employee_contracts
  for each row
  execute function private.set_updated_at();

create trigger organizations_audit
  after insert or update or delete on public.organizations
  for each row
  execute function private.write_audit();

create trigger establishments_audit
  after insert or update or delete on public.establishments
  for each row
  execute function private.write_audit();

create trigger departments_audit
  after insert or update or delete on public.departments
  for each row
  execute function private.write_audit();

create trigger employees_audit
  after insert or update or delete on public.employees
  for each row
  execute function private.write_audit();

create trigger employee_cpf_audit
  after insert or update or delete on public.employee_cpf
  for each row
  execute function private.write_audit();

create trigger employee_contracts_audit
  after insert or update or delete on public.employee_contracts
  for each row
  execute function private.write_audit();

create trigger employee_union_memberships_audit
  after insert or update or delete on public.employee_union_memberships
  for each row
  execute function private.write_audit();

alter table public.organizations enable row level security;
alter table public.organization_users enable row level security;
alter table public.cost_centers enable row level security;
alter table public.establishments enable row level security;
alter table public.departments enable row level security;
alter table public.employee_categories enable row level security;
alter table public.employees enable row level security;
alter table public.employee_cpf enable row level security;
alter table public.unions enable row level security;
alter table public.employee_union_memberships enable row level security;
alter table public.employee_contracts enable row level security;
alter table public.employee_restrictions enable row level security;
alter table public.audit_logs enable row level security;

alter table public.organizations force row level security;
alter table public.organization_users force row level security;
alter table public.cost_centers force row level security;
alter table public.establishments force row level security;
alter table public.departments force row level security;
alter table public.employee_categories force row level security;
alter table public.employees force row level security;
alter table public.employee_cpf force row level security;
alter table public.unions force row level security;
alter table public.employee_union_memberships force row level security;
alter table public.employee_contracts force row level security;
alter table public.employee_restrictions force row level security;
alter table public.audit_logs force row level security;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'organizations',
    'organization_users',
    'cost_centers',
    'establishments',
    'departments',
    'employee_categories',
    'employees',
    'employee_cpf',
    'unions',
    'employee_union_memberships',
    'employee_contracts',
    'employee_restrictions',
    'audit_logs'
  ]
  loop
    execute format('revoke all on table public.%I from public, anon', table_name);
    execute format(
      'grant select, insert, update, delete on table public.%I to service_role',
      table_name
    );
  end loop;
end;
$$;

grant select, insert, update, delete on table public.organizations to authenticated;
grant select, insert, update, delete on table public.organization_users to authenticated;
grant select, insert, update, delete on table public.cost_centers to authenticated;
grant select, insert, update, delete on table public.establishments to authenticated;
grant select, insert, update, delete on table public.departments to authenticated;
grant select, insert, update, delete on table public.employee_categories to authenticated;
grant select, insert, update, delete on table public.employees to authenticated;
grant select, insert, update, delete on table public.employee_cpf to authenticated;
grant select, insert, update, delete on table public.unions to authenticated;
grant select, insert, update, delete on table public.employee_union_memberships to authenticated;
grant select, insert, update, delete on table public.employee_contracts to authenticated;
grant select, insert, update, delete on table public.employee_restrictions to authenticated;
grant select on table public.audit_logs to authenticated;

create policy organizations_select
  on public.organizations
  for select
  to authenticated
  using (private.is_member(id));

create policy organizations_insert
  on public.organizations
  for insert
  to authenticated
  with check (created_by = auth.uid());

create policy organizations_update
  on public.organizations
  for update
  to authenticated
  using (private.has_role(id, array['company_admin', 'hr_manager']))
  with check (private.has_role(id, array['company_admin', 'hr_manager']));

create policy organization_users_select
  on public.organization_users
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy organization_users_insert
  on public.organization_users
  for insert
  to authenticated
  with check (private.has_role(organization_id, array['company_admin']));

create policy organization_users_update
  on public.organization_users
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin']))
  with check (private.has_role(organization_id, array['company_admin']));

create policy organization_users_delete
  on public.organization_users
  for delete
  to authenticated
  using (private.has_role(organization_id, array['company_admin']));

create policy cost_centers_select
  on public.cost_centers
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy cost_centers_write
  on public.cost_centers
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy establishments_select
  on public.establishments
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy establishments_write
  on public.establishments
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy departments_select
  on public.departments
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy departments_write
  on public.departments
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy employee_categories_select
  on public.employee_categories
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy employee_categories_write
  on public.employee_categories
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy employees_select
  on public.employees
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy employees_insert
  on public.employees
  for insert
  to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employees_update
  on public.employees
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employee_cpf_access
  on public.employee_cpf
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy unions_select
  on public.unions
  for select
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy unions_write
  on public.unions
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy employee_union_memberships_access
  on public.employee_union_memberships
  for all
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employee_contracts_select
  on public.employee_contracts
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy employee_contracts_insert
  on public.employee_contracts
  for insert
  to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employee_contracts_update
  on public.employee_contracts
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employee_restrictions_select
  on public.employee_restrictions
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy employee_restrictions_insert
  on public.employee_restrictions
  for insert
  to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employee_restrictions_update
  on public.employee_restrictions
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy audit_logs_select
  on public.audit_logs
  for select
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));
