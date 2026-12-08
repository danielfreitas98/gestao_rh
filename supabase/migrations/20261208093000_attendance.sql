-- Fase 6. Férias e indisponibilidade não têm motivo.
-- A marcação do aplicativo não tem foto. O AFD entra só depois da validação no servidor.

alter table public.establishments
  add column latitude double precision,
  add column longitude double precision,
  add column geofence_radius_meters integer;

alter table public.establishments
  add constraint establishments_geofence_check check (
    (latitude is null and longitude is null and geofence_radius_meters is null)
    or (
      latitude between -90 and 90
      and longitude between -180 and 180
      and geofence_radius_meters between 1 and 50000
    )
  );

comment on column public.establishments.geofence_radius_meters is
  'Raio informado pela empresa, em metros. Não há valor legal padrão.';

alter table public.compliance_occurrences
  drop constraint compliance_occurrences_class_check;

alter table public.compliance_occurrences
  add constraint compliance_occurrences_class_check check (
    class in ('labor_rule', 'contract', 'allocation', 'parameterization', 'adoption_conflict', 'attendance')
  );

create table public.employee_absences (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  kind text not null,
  starts_on date not null,
  ends_on date not null,
  blocks_schedule boolean not null default true,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint employee_absences_kind_check check (kind in ('vacation', 'unavailable')),
  constraint employee_absences_period check (ends_on >= starts_on and ends_on - starts_on <= 366)
);

comment on table public.employee_absences is
  'Férias ou indisponibilidade. Sem motivo, CID, atestado ou observação.';

create table public.employee_user_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null unique references public.employees (id) on delete cascade,
  user_id uuid not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint employee_user_links_user_unique unique (organization_id, user_id)
);

create table public.location_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  user_id uuid not null,
  notice_version text not null,
  acknowledged_at timestamptz not null default now(),
  constraint location_acknowledgements_unique unique (employee_id, notice_version),
  constraint location_acknowledgements_version_length check (char_length(notice_version) between 2 and 40)
);

comment on table public.location_acknowledgements is
  'Registro do aviso de geolocalização. Não é a base legal do contrato de trabalho.';

create table public.attendance_import_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  file_name text not null,
  status text not null,
  record_count integer not null default 0,
  error_message text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint attendance_import_batches_status_check check (status in ('imported', 'rejected')),
  constraint attendance_import_batches_name_length check (char_length(btrim(file_name)) between 1 and 180),
  constraint attendance_import_batches_count_check check (record_count >= 0)
);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete restrict,
  recorded_at timestamptz not null,
  mark_type text not null,
  latitude double precision,
  longitude double precision,
  approval_status text not null,
  origin text not null,
  nsr text,
  import_batch_id uuid references public.attendance_import_batches (id) on delete restrict,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint attendance_records_mark_check check (mark_type in ('in', 'break_start', 'break_end', 'out', 'mark')),
  constraint attendance_records_status_check check (approval_status in ('pendente', 'aprovado', 'fora_do_raio')),
  constraint attendance_records_origin_check check (origin in ('app', 'afd')),
  constraint attendance_records_shape_check check (
    (origin = 'app' and latitude is not null and longitude is not null and nsr is null and import_batch_id is null)
    or (origin = 'afd' and latitude is null and longitude is null and nsr is not null and import_batch_id is not null)
  )
);

comment on table public.attendance_records is
  'Marcação sem foto. A origem app guarda a coordenada do toque; a origem afd guarda o NSR.';

create unique index attendance_records_nsr_unique
  on public.attendance_records (organization_id, nsr)
  where origin = 'afd';

create index attendance_records_employee_idx
  on public.attendance_records (employee_id, recorded_at);

create table public.attendance_parameters (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  late_tolerance_minutes integer,
  constraint attendance_parameters_tolerance_check check (
    late_tolerance_minutes is null or late_tolerance_minutes between 0 and 180
  )
);

comment on column public.attendance_parameters.late_tolerance_minutes is
  'Tolerância de atraso informada pela empresa, em minutos. Nulo significa que o atraso não é classificado.';

create or replace function private.freeze_location_acknowledgement()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'location acknowledgement is immutable';
end;
$$;

create trigger location_acknowledgements_freeze
  before update on public.location_acknowledgements
  for each row
  execute function private.freeze_location_acknowledgement();

create or replace function private.guard_attendance_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.organization_id is distinct from old.organization_id
     or new.employee_id is distinct from old.employee_id
     or new.recorded_at is distinct from old.recorded_at
     or new.mark_type is distinct from old.mark_type
     or new.latitude is distinct from old.latitude
     or new.longitude is distinct from old.longitude
     or new.origin is distinct from old.origin
     or new.nsr is distinct from old.nsr
     or new.import_batch_id is distinct from old.import_batch_id
     or new.created_by is distinct from old.created_by
  then
    raise exception 'attendance record is immutable';
  end if;
  if old.approval_status = 'aprovado' or new.approval_status <> 'aprovado' then
    raise exception 'attendance approval is invalid';
  end if;
  if not private.has_role(old.organization_id, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'attendance approval is restricted';
  end if;
  return new;
end;
$$;

create trigger attendance_records_guard
  before update on public.attendance_records
  for each row
  execute function private.guard_attendance_update();

create or replace function public.save_employee_absence(
  target_employee uuid,
  absence_kind text,
  period_start date,
  period_end date
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  org_id uuid;
  absence_id uuid;
begin
  select organization_id into org_id from public.employees where id = target_employee;
  if org_id is null or not private.has_role(org_id, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'absence save is restricted';
  end if;
  if absence_kind not in ('vacation', 'unavailable') or period_start is null or period_end is null or period_end < period_start or period_end - period_start > 366 then
    raise exception 'absence period is invalid';
  end if;
  if exists (
    select 1 from public.employee_absences
    where employee_id = target_employee
      and starts_on <= period_end
      and ends_on >= period_start
  ) then
    raise exception 'absence period overlaps';
  end if;
  insert into public.employee_absences (organization_id, employee_id, kind, starts_on, ends_on)
  values (org_id, target_employee, absence_kind, period_start, period_end)
  returning id into absence_id;
  return absence_id;
end;
$$;

create or replace function public.link_employee_account(target_employee uuid, target_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  org_id uuid;
  account_id uuid;
  link_id uuid;
begin
  select organization_id into org_id from public.employees where id = target_employee;
  if org_id is null or not private.has_role(org_id, array['company_admin', 'hr_manager']) then
    raise exception 'employee link is restricted';
  end if;
  if target_email is null or position('@' in btrim(target_email)) = 0 then
    raise exception 'employee link email is invalid';
  end if;
  select id into account_id from auth.users where lower(email) = lower(btrim(target_email));
  if account_id is null then
    raise exception 'employee account was not found';
  end if;
  insert into public.employee_user_links (organization_id, employee_id, user_id)
  values (org_id, target_employee, account_id)
  returning id into link_id;
  return link_id;
end;
$$;

create or replace function public.acknowledge_location_notice(target_employee uuid, version_code text)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  org_id uuid;
  notice_id uuid;
begin
  select links.organization_id into org_id
  from public.employee_user_links as links
  where links.employee_id = target_employee and links.user_id = auth.uid();
  if org_id is null then
    raise exception 'location acknowledgement is restricted';
  end if;
  if version_code is null or char_length(version_code) not between 2 and 40 then
    raise exception 'location notice is invalid';
  end if;
  insert into public.location_acknowledgements (organization_id, employee_id, user_id, notice_version)
  values (org_id, target_employee, auth.uid(), version_code)
  on conflict (employee_id, notice_version) do nothing
  returning id into notice_id;
  if notice_id is null then
    select acknowledgements.id into notice_id
    from public.location_acknowledgements as acknowledgements
    where acknowledgements.employee_id = target_employee
      and acknowledgements.notice_version = version_code;
  end if;
  return notice_id;
end;
$$;

create or replace function public.record_attendance_punch(
  target_employee uuid,
  mark_kind text,
  mark_latitude double precision,
  mark_longitude double precision
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  org_id uuid;
  establishment uuid;
  fence_lat double precision;
  fence_lng double precision;
  fence_radius integer;
  distance double precision;
  next_status text;
  punch_id uuid;
begin
  select organization_id into org_id
  from public.employee_user_links
  where employee_id = target_employee and user_id = auth.uid();
  if org_id is null then
    raise exception 'attendance punch is restricted';
  end if;
  if mark_kind not in ('in', 'break_start', 'break_end', 'out') then
    raise exception 'attendance mark is invalid';
  end if;
  if mark_latitude is null or mark_longitude is null or mark_latitude < -90 or mark_latitude > 90 or mark_longitude < -180 or mark_longitude > 180 then
    raise exception 'attendance location is invalid';
  end if;
  if not exists (
    select 1 from public.location_acknowledgements
    where employee_id = target_employee and user_id = auth.uid()
  ) then
    raise exception 'location acknowledgement is missing';
  end if;

  select establishment_id into establishment from public.employees where id = target_employee and organization_id = org_id;
  select latitude, longitude, geofence_radius_meters
    into fence_lat, fence_lng, fence_radius
  from public.establishments
  where id = establishment;

  if fence_lat is null or fence_lng is null or fence_radius is null then
    next_status := 'pendente';
  else
    distance := 6371000 * 2 * asin(least(1, sqrt(
      power(sin(radians(fence_lat - mark_latitude) / 2), 2)
      + cos(radians(mark_latitude)) * cos(radians(fence_lat)) * power(sin(radians(fence_lng - mark_longitude) / 2), 2)
    )));
    next_status := case when distance <= fence_radius then 'aprovado' else 'fora_do_raio' end;
  end if;

  insert into public.attendance_records (
    organization_id, employee_id, recorded_at, mark_type, latitude, longitude, approval_status, origin
  ) values (
    org_id, target_employee, clock_timestamp(), mark_kind, mark_latitude, mark_longitude, next_status, 'app'
  ) returning id into punch_id;
  return punch_id;
end;
$$;

create or replace function public.import_afd_batch(target_org uuid, file_name text, marks jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  batch_id uuid;
  inserted integer;
begin
  if not private.has_role(target_org, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'afd import is restricted';
  end if;
  if file_name is null or char_length(btrim(file_name)) not between 1 and 180 or jsonb_typeof(marks) <> 'array' or jsonb_array_length(marks) < 1 or jsonb_array_length(marks) > 20000 then
    raise exception 'afd file is invalid';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(marks) as item
    where coalesce(item ->> 'nsr', '') !~ '^[0-9]{1,9}$'
       or coalesce(item ->> 'cpf', '') !~ '^[0-9]{11}$'
       or (item ->> 'recorded_at') is null
  ) then
    raise exception 'afd file is invalid';
  end if;

  if exists (
    select item ->> 'nsr'
    from jsonb_array_elements(marks) as item
    group by item ->> 'nsr'
    having count(*) > 1
  ) then
    insert into public.attendance_import_batches (organization_id, file_name, status, record_count, error_message)
    values (target_org, btrim(file_name), 'rejected', 0, 'afd nsr is duplicated')
    returning id into batch_id;
    return jsonb_build_object('status', 'rejected', 'batch_id', batch_id, 'message', 'afd nsr is duplicated');
  end if;

  if exists (
    select 1
    from jsonb_array_elements(marks) as item
    left join public.employee_cpf as cpf
      on cpf.organization_id = target_org
     and cpf.cpf = item ->> 'cpf'
    where cpf.id is null
  ) then
    insert into public.attendance_import_batches (organization_id, file_name, status, record_count, error_message)
    values (target_org, btrim(file_name), 'rejected', 0, 'afd cpf was not found')
    returning id into batch_id;
    return jsonb_build_object('status', 'rejected', 'batch_id', batch_id, 'message', 'afd cpf was not found');
  end if;

  if exists (
    select 1
    from public.attendance_records as records
    join jsonb_array_elements(marks) as item on records.nsr = item ->> 'nsr'
    where records.organization_id = target_org
      and records.origin = 'afd'
  ) then
    insert into public.attendance_import_batches (organization_id, file_name, status, record_count, error_message)
    values (target_org, btrim(file_name), 'rejected', 0, 'afd nsr is duplicated')
    returning id into batch_id;
    return jsonb_build_object('status', 'rejected', 'batch_id', batch_id, 'message', 'afd nsr is duplicated');
  end if;

  insert into public.attendance_import_batches (organization_id, file_name, status, record_count)
  values (target_org, btrim(file_name), 'imported', jsonb_array_length(marks))
  returning id into batch_id;

  insert into public.attendance_records (
    organization_id, employee_id, recorded_at, mark_type, approval_status, origin, nsr, import_batch_id
  )
  select
    target_org,
    cpf.employee_id,
    (item ->> 'recorded_at')::timestamptz,
    'mark',
    'aprovado',
    'afd',
    item ->> 'nsr',
    batch_id
  from jsonb_array_elements(marks) as item
  join public.employee_cpf as cpf
    on cpf.organization_id = target_org
   and cpf.cpf = item ->> 'cpf';

  get diagnostics inserted = row_count;
  if inserted <> jsonb_array_length(marks) then
    raise exception 'afd file is invalid';
  end if;
  return jsonb_build_object('status', 'imported', 'batch_id', batch_id, 'count', inserted);
end;
$$;

create or replace function public.save_geofence(
  target_establishment uuid,
  mark_latitude double precision,
  mark_longitude double precision,
  radius_meters integer
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  org_id uuid;
begin
  select organization_id into org_id from public.establishments where id = target_establishment;
  if org_id is null or not private.has_role(org_id, array['company_admin', 'hr_manager']) then
    raise exception 'geofence save is restricted';
  end if;
  update public.establishments
  set latitude = mark_latitude,
      longitude = mark_longitude,
      geofence_radius_meters = radius_meters,
      updated_at = now()
  where id = target_establishment
    and organization_id = org_id;
end;
$$;

create or replace function public.save_late_tolerance(target_org uuid, minutes integer)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not private.has_role(target_org, array['company_admin', 'hr_manager']) then
    raise exception 'late tolerance save is restricted';
  end if;
  if minutes is not null and (minutes < 0 or minutes > 180) then
    raise exception 'late tolerance is invalid';
  end if;
  insert into public.attendance_parameters (organization_id, late_tolerance_minutes)
  values (target_org, minutes)
  on conflict (organization_id) do update set late_tolerance_minutes = excluded.late_tolerance_minutes;
end;
$$;

revoke all on function private.freeze_location_acknowledgement() from public, anon;
revoke all on function private.guard_attendance_update() from public, anon;
revoke all on function public.save_employee_absence(uuid, text, date, date) from public, anon;
revoke all on function public.link_employee_account(uuid, text) from public, anon;
revoke all on function public.acknowledge_location_notice(uuid, text) from public, anon;
revoke all on function public.record_attendance_punch(uuid, text, double precision, double precision) from public, anon;
revoke all on function public.import_afd_batch(uuid, text, jsonb) from public, anon;
revoke all on function public.save_geofence(uuid, double precision, double precision, integer) from public, anon;
revoke all on function public.save_late_tolerance(uuid, integer) from public, anon;

grant execute on function private.freeze_location_acknowledgement() to authenticated;
grant execute on function private.guard_attendance_update() to authenticated;
grant execute on function public.save_employee_absence(uuid, text, date, date) to authenticated;
grant execute on function public.link_employee_account(uuid, text) to authenticated;
grant execute on function public.acknowledge_location_notice(uuid, text) to authenticated;
grant execute on function public.record_attendance_punch(uuid, text, double precision, double precision) to authenticated;
grant execute on function public.import_afd_batch(uuid, text, jsonb) to authenticated;
grant execute on function public.save_geofence(uuid, double precision, double precision, integer) to authenticated;
grant execute on function public.save_late_tolerance(uuid, integer) to authenticated;

alter table public.employee_absences enable row level security;
alter table public.employee_user_links enable row level security;
alter table public.location_acknowledgements enable row level security;
alter table public.attendance_import_batches enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_parameters enable row level security;
alter table public.employee_absences force row level security;
alter table public.employee_user_links force row level security;
alter table public.location_acknowledgements force row level security;
alter table public.attendance_import_batches force row level security;
alter table public.attendance_records force row level security;
alter table public.attendance_parameters force row level security;

revoke all on table public.employee_absences from public, anon;
revoke all on table public.employee_user_links from public, anon;
revoke all on table public.location_acknowledgements from public, anon;
revoke all on table public.attendance_import_batches from public, anon;
revoke all on table public.attendance_records from public, anon;
revoke all on table public.attendance_parameters from public, anon;

grant select, insert, delete on table public.employee_absences to authenticated;
grant select, insert, delete on table public.employee_user_links to authenticated;
grant select, insert on table public.location_acknowledgements to authenticated;
grant select, insert on table public.attendance_import_batches to authenticated;
grant select, insert, update on table public.attendance_records to authenticated;
grant select, insert, update on table public.attendance_parameters to authenticated;
grant select, insert, update, delete on table public.employee_absences to service_role;
grant select, insert, update, delete on table public.employee_user_links to service_role;
grant select, insert, update, delete on table public.location_acknowledgements to service_role;
grant select, insert, update, delete on table public.attendance_import_batches to service_role;
grant select, insert, update, delete on table public.attendance_records to service_role;
grant select, insert, update, delete on table public.attendance_parameters to service_role;

create policy employee_absences_select on public.employee_absences for select to authenticated
  using (private.is_member(organization_id));
create policy employee_absences_insert on public.employee_absences for insert to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));
create policy employee_absences_delete on public.employee_absences for delete to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy employee_user_links_select on public.employee_user_links for select to authenticated
  using (private.is_member(organization_id) and (user_id = auth.uid() or private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])));
create policy employee_user_links_insert on public.employee_user_links for insert to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));
create policy employee_user_links_delete on public.employee_user_links for delete to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy location_acknowledgements_select on public.location_acknowledgements for select to authenticated
  using (user_id = auth.uid() or private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));
create policy location_acknowledgements_insert on public.location_acknowledgements for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.employee_user_links as links
      where links.employee_id = location_acknowledgements.employee_id
        and links.user_id = auth.uid()
        and links.organization_id = location_acknowledgements.organization_id
    )
  );

create policy attendance_batches_select on public.attendance_import_batches for select to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));
create policy attendance_batches_insert on public.attendance_import_batches for insert to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy attendance_records_select on public.attendance_records for select to authenticated
  using (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    or exists (
      select 1 from public.employee_user_links as links
      where links.employee_id = attendance_records.employee_id
        and links.user_id = auth.uid()
        and links.organization_id = attendance_records.organization_id
    )
  );
create policy attendance_records_insert on public.attendance_records for insert to authenticated
  with check (
    (
      origin = 'app'
      and created_by = auth.uid()
      and exists (
        select 1 from public.employee_user_links as links
        where links.employee_id = attendance_records.employee_id
          and links.user_id = auth.uid()
          and links.organization_id = attendance_records.organization_id
      )
    )
    or (
      origin = 'afd'
      and private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    )
  );
create policy attendance_records_update on public.attendance_records for update to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst']));

create policy attendance_parameters_select on public.attendance_parameters for select to authenticated
  using (private.is_member(organization_id));
create policy attendance_parameters_insert on public.attendance_parameters for insert to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));
create policy attendance_parameters_update on public.attendance_parameters for update to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));
