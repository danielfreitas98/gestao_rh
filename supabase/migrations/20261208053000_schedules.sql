-- Escalas da Fase 3.
-- A versão publicada não muda. O turno que cruza a meia-noite continua um intervalo só,
-- calculado no fuso gravado na versão. A sobreposição de intervalos é rejeitada.
-- O descanso entre jornadas é medido; o mínimo adotado fica na versão (660 minutos no início)
-- para o motor de conformidade, sem travar a publicação.

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  establishment_id uuid not null references public.establishments (id) on delete restrict,
  name text not null,
  pattern text not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedules_name_length check (char_length(btrim(name)) between 2 and 160),
  constraint schedules_pattern_check check (pattern in ('weekly_5x2', 'shift_12x36', 'fixed_shift', 'custom_cycle')),
  constraint schedules_name_unique unique (organization_id, name)
);

create table public.schedule_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  version_number integer not null,
  status text not null default 'draft',
  period_start date not null,
  period_end date not null,
  time_zone text not null,
  minimum_rest_minutes integer not null default 660,
  pattern_snapshot jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  published_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedule_versions_number_unique unique (schedule_id, version_number),
  constraint schedule_versions_number_positive check (version_number > 0),
  constraint schedule_versions_status_check check (status in ('draft', 'published')),
  constraint schedule_versions_period check (period_end >= period_start and period_end - period_start <= 365),
  constraint schedule_versions_timezone_length check (char_length(btrim(time_zone)) between 3 and 64),
  constraint schedule_versions_rest_check check (minimum_rest_minutes between 60 and 2880),
  constraint schedule_versions_publish_check check (
    (status = 'draft' and published_at is null and published_by is null)
    or (status = 'published' and published_at is not null and published_by is not null)
  )
);

create unique index schedule_versions_one_draft
  on public.schedule_versions (schedule_id)
  where status = 'draft';

comment on column public.schedule_versions.minimum_rest_minutes is
  'Parâmetro adotado nesta versão para o descanso entre jornadas, em minutos. 660 é o valor inicial, não um limite cravado no gerador.';

comment on table public.schedule_versions is
  'Rascunho editável ou versão publicada imutável. A vigente é a publicada de maior número.';

create table public.shift_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_version_id uuid not null references public.schedule_versions (id) on delete cascade,
  shift_key text not null,
  name text not null,
  start_minute integer not null,
  end_minute integer not null,
  created_at timestamptz not null default now(),
  constraint shift_definitions_key_unique unique (schedule_version_id, shift_key),
  constraint shift_definitions_key_check check (shift_key ~ '^[a-z0-9_-]{1,40}$'),
  constraint shift_definitions_name_length check (char_length(btrim(name)) between 2 and 80),
  constraint shift_definitions_minutes check (
    start_minute between 0 and 1439
    and end_minute between 0 and 1439
    and start_minute <> end_minute
  )
);

comment on table public.shift_definitions is
  'Entrada e saída locais. Se a saída for menor que a entrada, o turno cruza a meia-noite e segue inteiro.';

create table public.schedule_days (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_version_id uuid not null references public.schedule_versions (id) on delete cascade,
  work_date date not null,
  day_kind text not null,
  shift_definition_id uuid references public.shift_definitions (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint schedule_days_date_unique unique (schedule_version_id, work_date),
  constraint schedule_days_kind_check check (day_kind in ('work', 'off', 'dsr')),
  constraint schedule_days_shift_check check (
    (day_kind = 'work' and shift_definition_id is not null)
    or (day_kind <> 'work' and shift_definition_id is null)
  )
);

create table public.schedule_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_version_id uuid not null references public.schedule_versions (id) on delete cascade,
  schedule_day_id uuid not null references public.schedule_days (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint schedule_assignments_employee_day unique (schedule_day_id, employee_id),
  constraint schedule_assignments_interval check (ends_at > starts_at)
);

create index schedule_versions_schedule_idx on public.schedule_versions (schedule_id, version_number);
create index schedule_days_version_idx on public.schedule_days (schedule_version_id, work_date);
create index schedule_assignments_employee_idx on public.schedule_assignments (employee_id, starts_at, ends_at);
create index schedules_org_idx on public.schedules (organization_id);

create or replace function public.local_shift_bounds(
  work_date date,
  start_minute integer,
  end_minute integer,
  time_zone text
)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
set search_path = public
as $$
declare
  start_local timestamp;
  end_local timestamp;
begin
  if start_minute < 0 or start_minute > 1439 or end_minute < 0 or end_minute > 1439 or start_minute = end_minute then
    raise exception 'schedule shift is invalid';
  end if;

  start_local := work_date::timestamp + (start_minute * interval '1 minute');
  end_local := work_date::timestamp + (end_minute * interval '1 minute');
  starts_at := start_local at time zone time_zone;
  ends_at := end_local at time zone time_zone;
  if ends_at <= starts_at then
    ends_at := ends_at + interval '1 day';
  end if;
  return next;
end;
$$;

create or replace function public.rest_minutes(previous_end timestamptz, next_start timestamptz)
returns integer
language sql
immutable
as $$
  select (extract(epoch from (next_start - previous_end)) / 60)::integer
$$;

create or replace function private.guard_schedule_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'schedule publish is restricted';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'published' then
      raise exception 'published schedule version is immutable';
    end if;
    return old;
  end if;

  if old.status = 'published' then
    raise exception 'published schedule version is immutable';
  end if;

  if new.status = 'published' then
    if private.user_role(old.organization_id) not in ('company_admin', 'hr_manager') then
      raise exception 'schedule publish is restricted';
    end if;
    if new.organization_id is distinct from old.organization_id
       or new.schedule_id is distinct from old.schedule_id
       or new.version_number is distinct from old.version_number
       or new.period_start is distinct from old.period_start
       or new.period_end is distinct from old.period_end
       or new.time_zone is distinct from old.time_zone
       or new.minimum_rest_minutes is distinct from old.minimum_rest_minutes
       or new.pattern_snapshot is distinct from old.pattern_snapshot
       or new.published_by is distinct from auth.uid()
    then
      raise exception 'publishing cannot change the version contents';
    end if;
    return new;
  end if;

  if new.status <> 'draft'
     or new.organization_id is distinct from old.organization_id
     or new.schedule_id is distinct from old.schedule_id
     or new.version_number is distinct from old.version_number
  then
    raise exception 'schedule version status is restricted';
  end if;

  return new;
end;
$$;

create or replace function private.guard_schedule_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.schedule_versions
    where schedule_id = old.id
      and status = 'published'
  ) then
    raise exception 'published schedule version is immutable';
  end if;
  return old;
end;
$$;

create or replace function private.guard_schedule_child()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  version_id uuid;
  version_status text;
  version_org uuid;
begin
  version_id := case when tg_op = 'DELETE' then old.schedule_version_id else new.schedule_version_id end;
  select status, organization_id into version_status, version_org
  from public.schedule_versions
  where id = version_id;

  if version_status is distinct from 'draft' then
    raise exception 'published schedule version is immutable';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if new.organization_id is distinct from version_org then
    raise exception 'schedule day is invalid';
  end if;

  if tg_table_name = 'schedule_days' then
    if new.shift_definition_id is not null
       and not exists (
         select 1
         from public.shift_definitions
         where id = new.shift_definition_id
           and schedule_version_id = new.schedule_version_id
           and organization_id = new.organization_id
       )
    then
      raise exception 'schedule day is invalid';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.prepare_schedule_assignment()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  day_row public.schedule_days;
  version_row public.schedule_versions;
  shift_row public.shift_definitions;
  schedule_row public.schedules;
  employee_row public.employees;
  bounds record;
begin
  select * into day_row from public.schedule_days where id = new.schedule_day_id;
  if day_row.id is null or day_row.day_kind <> 'work' or day_row.shift_definition_id is null then
    raise exception 'schedule day is invalid';
  end if;

  select * into version_row from public.schedule_versions where id = day_row.schedule_version_id;
  if version_row.status is distinct from 'draft' then
    raise exception 'published schedule version is immutable';
  end if;

  select * into shift_row from public.shift_definitions where id = day_row.shift_definition_id;
  select * into schedule_row from public.schedules where id = version_row.schedule_id;

  select * into bounds
  from public.local_shift_bounds(day_row.work_date, shift_row.start_minute, shift_row.end_minute, version_row.time_zone);

  new.organization_id := day_row.organization_id;
  new.schedule_version_id := day_row.schedule_version_id;
  new.starts_at := bounds.starts_at;
  new.ends_at := bounds.ends_at;

  select * into employee_row from public.employees where id = new.employee_id;
  if employee_row.id is null or employee_row.organization_id is distinct from new.organization_id then
    raise exception 'employee is outside the organization';
  end if;
  if employee_row.status <> 'active' then
    raise exception 'employee cannot be scheduled';
  end if;
  if employee_row.establishment_id is not null
     and employee_row.establishment_id is distinct from schedule_row.establishment_id then
    raise exception 'employee is outside the establishment';
  end if;

  if exists (
    select 1
    from public.schedule_assignments other
    join public.schedule_versions other_version on other_version.id = other.schedule_version_id
    where other.employee_id = new.employee_id
      and other.id is distinct from new.id
      and tstzrange(other.starts_at, other.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
      and (
        other.schedule_version_id = new.schedule_version_id
        or (
          other_version.schedule_id is distinct from version_row.schedule_id
          and (
            other_version.status = 'draft'
            or (
              other_version.status = 'published'
              and other_version.version_number = (
                select max(candidate.version_number)
                from public.schedule_versions candidate
                where candidate.schedule_id = other_version.schedule_id
                  and candidate.status = 'published'
              )
            )
          )
        )
      )
  ) then
    raise exception 'overlapping shift';
  end if;

  return new;
end;
$$;

create or replace function private.guard_assignment_delete()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  version_status text;
begin
  select status into version_status
  from public.schedule_versions
  where id = old.schedule_version_id;

  if version_status is distinct from 'draft' then
    raise exception 'published schedule version is immutable';
  end if;
  return old;
end;
$$;

create or replace function public.create_schedule_draft(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  establishment uuid;
  org_id uuid;
  time_zone text;
  schedule_id uuid;
  version_id uuid;
  pattern text;
  period_start date;
  period_end date;
  minimum_rest integer;
  shift_row jsonb;
  day_row jsonb;
  shift_id uuid;
  current_key text;
  known_keys text[] := array[]::text[];
  expected_days integer;
  actual_days integer;
begin
  if auth.uid() is null then
    raise exception 'schedule draft is restricted';
  end if;

  establishment := (payload ->> 'establishment_id')::uuid;
  select establishments.organization_id, establishments.timezone
    into org_id, time_zone
  from public.establishments
  where establishments.id = establishment;

  if org_id is null then
    raise exception 'establishment is outside the organization';
  end if;
  if not private.has_role(org_id, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'schedule draft is restricted';
  end if;

  pattern := payload ->> 'pattern';
  if pattern not in ('weekly_5x2', 'shift_12x36', 'fixed_shift', 'custom_cycle') then
    raise exception 'schedule pattern is invalid';
  end if;
  if char_length(btrim(coalesce(payload ->> 'name', ''))) not between 2 and 160 then
    raise exception 'schedule pattern is invalid';
  end if;

  period_start := (payload ->> 'period_start')::date;
  period_end := (payload ->> 'period_end')::date;
  minimum_rest := (payload ->> 'minimum_rest_minutes')::integer;
  if period_start is null or period_end is null or period_end < period_start or period_end - period_start > 365 then
    raise exception 'schedule period is invalid';
  end if;
  if minimum_rest is null or minimum_rest < 60 or minimum_rest > 2880 then
    raise exception 'schedule rest parameter is invalid';
  end if;

  insert into public.schedules (organization_id, establishment_id, name, pattern, created_by)
  values (org_id, establishment, btrim(payload ->> 'name'), pattern, auth.uid())
  returning id into schedule_id;

  insert into public.schedule_versions (
    organization_id, schedule_id, version_number, status,
    period_start, period_end, time_zone, minimum_rest_minutes, pattern_snapshot
  ) values (
    org_id, schedule_id, 1, 'draft',
    period_start, period_end, time_zone, minimum_rest,
    coalesce(payload -> 'pattern_snapshot', '{}'::jsonb)
  ) returning id into version_id;

  for shift_row in select value from jsonb_array_elements(coalesce(payload -> 'shifts', '[]'::jsonb))
  loop
    current_key := shift_row ->> 'key';
    if current_key is null or current_key = any (known_keys) then
      raise exception 'schedule shift is invalid';
    end if;
    known_keys := array_append(known_keys, current_key);
    insert into public.shift_definitions (
      organization_id, schedule_version_id, shift_key, name, start_minute, end_minute
    ) values (
      org_id,
      version_id,
      current_key,
      btrim(shift_row ->> 'name'),
      (shift_row ->> 'start_minute')::integer,
      (shift_row ->> 'end_minute')::integer
    );
  end loop;

  if coalesce(array_length(known_keys, 1), 0) < 1 then
    raise exception 'schedule shift is invalid';
  end if;

  for day_row in select value from jsonb_array_elements(coalesce(payload -> 'days', '[]'::jsonb))
  loop
    current_key := nullif(day_row ->> 'shift_key', '');
    if day_row ->> 'day_kind' = 'work' then
      if current_key is null or not (current_key = any (known_keys)) then
        raise exception 'schedule day is invalid';
      end if;
      select id into shift_id
      from public.shift_definitions
      where schedule_version_id = version_id
        and shift_definitions.shift_key = current_key;
    elsif day_row ->> 'day_kind' in ('off', 'dsr') and current_key is null then
      shift_id := null;
    else
      raise exception 'schedule day is invalid';
    end if;

    insert into public.schedule_days (
      organization_id, schedule_version_id, work_date, day_kind, shift_definition_id
    ) values (
      org_id,
      version_id,
      (day_row ->> 'work_date')::date,
      day_row ->> 'day_kind',
      shift_id
    );
  end loop;

  expected_days := period_end - period_start + 1;
  select count(*) into actual_days from public.schedule_days where schedule_version_id = version_id;
  if actual_days <> expected_days then
    raise exception 'schedule day is invalid';
  end if;

  if exists (
    select 1
    from generate_series(period_start, period_end, interval '1 day') as series(day)
    where not exists (
      select 1
      from public.schedule_days
      where schedule_version_id = version_id
        and work_date = series.day::date
    )
  ) then
    raise exception 'schedule day is invalid';
  end if;

  return schedule_id;
end;
$$;

create or replace function public.copy_schedule_version(source_version uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  source public.schedule_versions;
  next_number integer;
  new_version uuid;
begin
  select * into source from public.schedule_versions where id = source_version;
  if source.id is null
     or source.status <> 'published'
     or source.version_number is distinct from (
       select max(version_number)
       from public.schedule_versions
       where schedule_id = source.schedule_id
         and status = 'published'
     )
  then
    raise exception 'schedule revision requires the published version';
  end if;

  if not private.has_role(source.organization_id, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'schedule draft is restricted';
  end if;

  if exists (
    select 1
    from public.schedule_versions
    where schedule_id = source.schedule_id
      and status = 'draft'
  ) then
    raise exception 'schedule draft already exists';
  end if;

  select coalesce(max(version_number), 0) + 1 into next_number
  from public.schedule_versions
  where schedule_id = source.schedule_id;

  insert into public.schedule_versions (
    organization_id, schedule_id, version_number, status,
    period_start, period_end, time_zone, minimum_rest_minutes, pattern_snapshot
  ) values (
    source.organization_id, source.schedule_id, next_number, 'draft',
    source.period_start, source.period_end, source.time_zone,
    source.minimum_rest_minutes, source.pattern_snapshot
  ) returning id into new_version;

  insert into public.shift_definitions (
    organization_id, schedule_version_id, shift_key, name, start_minute, end_minute
  )
  select organization_id, new_version, shift_key, name, start_minute, end_minute
  from public.shift_definitions
  where schedule_version_id = source.id;

  insert into public.schedule_days (
    organization_id, schedule_version_id, work_date, day_kind, shift_definition_id
  )
  select source.organization_id, new_version, days.work_date, days.day_kind, copied.id
  from public.schedule_days as days
  left join public.shift_definitions as original on original.id = days.shift_definition_id
  left join public.shift_definitions as copied
    on copied.schedule_version_id = new_version
   and copied.shift_key = original.shift_key
  where days.schedule_version_id = source.id;

  insert into public.schedule_assignments (schedule_day_id, employee_id)
  select copied_day.id, assignments.employee_id
  from public.schedule_assignments as assignments
  join public.schedule_days as original_day on original_day.id = assignments.schedule_day_id
  join public.schedule_days as copied_day
    on copied_day.schedule_version_id = new_version
   and copied_day.work_date = original_day.work_date
  where assignments.schedule_version_id = source.id;

  return source.schedule_id;
end;
$$;

revoke all on function public.local_shift_bounds(date, integer, integer, text) from public, anon;
revoke all on function public.rest_minutes(timestamptz, timestamptz) from public, anon;
revoke all on function public.create_schedule_draft(jsonb) from public, anon;
revoke all on function public.copy_schedule_version(uuid) from public, anon;
revoke all on function private.guard_schedule_version() from public, anon;
revoke all on function private.guard_schedule_delete() from public, anon;
revoke all on function private.guard_schedule_child() from public, anon;
revoke all on function private.prepare_schedule_assignment() from public, anon;
revoke all on function private.guard_assignment_delete() from public, anon;

grant execute on function public.local_shift_bounds(date, integer, integer, text) to authenticated;
grant execute on function public.rest_minutes(timestamptz, timestamptz) to authenticated;
grant execute on function public.create_schedule_draft(jsonb) to authenticated;
grant execute on function public.copy_schedule_version(uuid) to authenticated;
grant execute on function private.guard_schedule_version() to authenticated;
grant execute on function private.guard_schedule_delete() to authenticated;
grant execute on function private.guard_schedule_child() to authenticated;
grant execute on function private.prepare_schedule_assignment() to authenticated;
grant execute on function private.guard_assignment_delete() to authenticated;

create trigger schedules_guard_delete
  before delete on public.schedules
  for each row
  execute function private.guard_schedule_delete();

create trigger schedule_versions_guard
  before insert or update or delete on public.schedule_versions
  for each row
  execute function private.guard_schedule_version();

create trigger schedule_versions_audit
  after insert or update or delete on public.schedule_versions
  for each row
  execute function private.write_audit();

create trigger shift_definitions_guard
  before insert or update or delete on public.shift_definitions
  for each row
  execute function private.guard_schedule_child();

create trigger schedule_days_guard
  before insert or update or delete on public.schedule_days
  for each row
  execute function private.guard_schedule_child();

create trigger schedule_assignments_prepare
  before insert on public.schedule_assignments
  for each row
  execute function private.prepare_schedule_assignment();

create trigger schedule_assignments_guard_delete
  before delete on public.schedule_assignments
  for each row
  execute function private.guard_assignment_delete();

alter table public.schedules enable row level security;
alter table public.schedule_versions enable row level security;
alter table public.shift_definitions enable row level security;
alter table public.schedule_days enable row level security;
alter table public.schedule_assignments enable row level security;

alter table public.schedules force row level security;
alter table public.schedule_versions force row level security;
alter table public.shift_definitions force row level security;
alter table public.schedule_days force row level security;
alter table public.schedule_assignments force row level security;

revoke all on table public.schedules from public, anon;
revoke all on table public.schedule_versions from public, anon;
revoke all on table public.shift_definitions from public, anon;
revoke all on table public.schedule_days from public, anon;
revoke all on table public.schedule_assignments from public, anon;

grant select, insert, update, delete on table public.schedules to service_role;
grant select, insert, update, delete on table public.schedule_versions to service_role;
grant select, insert, update, delete on table public.shift_definitions to service_role;
grant select, insert, update, delete on table public.schedule_days to service_role;
grant select, insert, update, delete on table public.schedule_assignments to service_role;

grant select, insert, update, delete on table public.schedules to authenticated;
grant select, insert, update, delete on table public.schedule_versions to authenticated;
grant select, insert, update, delete on table public.shift_definitions to authenticated;
grant select, insert, update, delete on table public.schedule_days to authenticated;
grant select, insert, update, delete on table public.schedule_assignments to authenticated;

create policy schedules_select
  on public.schedules
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy schedules_insert
  on public.schedules
  for insert
  to authenticated
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.establishments
      where id = establishment_id
        and organization_id = schedules.organization_id
    )
  );

create policy schedules_update
  on public.schedules
  for update
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy schedules_delete
  on public.schedules
  for delete
  to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy schedule_versions_select
  on public.schedule_versions
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy schedule_versions_insert
  on public.schedule_versions
  for insert
  to authenticated
  with check (
    status = 'draft'
    and private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
  );

create policy schedule_versions_update_draft
  on public.schedule_versions
  for update
  to authenticated
  using (
    status = 'draft'
    and private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
  )
  with check (
    status = 'draft'
    and private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
  );

create policy schedule_versions_publish
  on public.schedule_versions
  for update
  to authenticated
  using (
    status = 'draft'
    and private.has_role(organization_id, array['company_admin', 'hr_manager'])
  )
  with check (
    status = 'published'
    and private.has_role(organization_id, array['company_admin', 'hr_manager'])
  );

create policy schedule_versions_delete
  on public.schedule_versions
  for delete
  to authenticated
  using (
    status = 'draft'
    and private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
  );

create policy shift_definitions_select
  on public.shift_definitions
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy shift_definitions_write
  on public.shift_definitions
  for all
  to authenticated
  using (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.schedule_versions
      where id = schedule_version_id
        and organization_id = shift_definitions.organization_id
        and status = 'draft'
    )
  )
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.schedule_versions
      where id = schedule_version_id
        and organization_id = shift_definitions.organization_id
        and status = 'draft'
    )
  );

create policy schedule_days_select
  on public.schedule_days
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy schedule_days_write
  on public.schedule_days
  for all
  to authenticated
  using (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.schedule_versions
      where id = schedule_version_id
        and organization_id = schedule_days.organization_id
        and status = 'draft'
    )
  )
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.schedule_versions
      where id = schedule_version_id
        and organization_id = schedule_days.organization_id
        and status = 'draft'
    )
  );

create policy schedule_assignments_select
  on public.schedule_assignments
  for select
  to authenticated
  using (private.is_member(organization_id));

create policy schedule_assignments_insert
  on public.schedule_assignments
  for insert
  to authenticated
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.schedule_days
      join public.schedule_versions on schedule_versions.id = schedule_days.schedule_version_id
      where schedule_days.id = schedule_day_id
        and schedule_days.organization_id = schedule_assignments.organization_id
        and schedule_versions.status = 'draft'
    )
  );

create policy schedule_assignments_delete
  on public.schedule_assignments
  for delete
  to authenticated
  using (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1
      from public.schedule_versions
      where id = schedule_version_id
        and status = 'draft'
    )
  );
