-- Fase 4. O catálogo guarda o limite; o código só mede.
-- O Bundle CLT Padrão nasce pendente de revisão. A ocorrência trabalhista só sai depois da adoção.
-- O intervalo do turno é informado; quando falta, o medidor registra pendência em vez de inventar a pausa.

alter table public.shift_definitions
  add column break_minutes integer;

alter table public.shift_definitions
  add constraint shift_definitions_break_check check (break_minutes is null or break_minutes >= 0);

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
  break_value integer;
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
    break_value := nullif(shift_row ->> 'break_minutes', '')::integer;
    if break_value is not null and break_value < 0 then
      raise exception 'schedule shift is invalid';
    end if;
    insert into public.shift_definitions (
      organization_id, schedule_version_id, shift_key, name, start_minute, end_minute, break_minutes
    ) values (
      org_id,
      version_id,
      current_key,
      btrim(shift_row ->> 'name'),
      (shift_row ->> 'start_minute')::integer,
      (shift_row ->> 'end_minute')::integer,
      break_value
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
    select 1 from public.schedule_versions
    where schedule_id = source.schedule_id and status = 'draft'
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
    organization_id, schedule_version_id, shift_key, name, start_minute, end_minute, break_minutes
  )
  select organization_id, new_version, shift_key, name, start_minute, end_minute, break_minutes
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

create table public.legislation_sources (
  id uuid primary key,
  title text not null,
  source_type text not null,
  official_url text,
  published_on date,
  created_at timestamptz not null default now(),
  constraint legislation_sources_type_check check (source_type in ('statute', 'agreement', 'catalog'))
);

create table public.legal_rules (
  id uuid primary key,
  organization_id uuid references public.organizations (id) on delete cascade,
  code text not null,
  name text not null,
  created_at timestamptz not null default now(),
  constraint legal_rules_code_check check (code ~ '^[a-z0-9_]{3,60}$'),
  constraint legal_rules_name_length check (char_length(btrim(name)) between 2 and 160)
);

create unique index legal_rules_catalog_code
  on public.legal_rules (code)
  where organization_id is null;

create table public.legal_rule_versions (
  id uuid primary key,
  rule_id uuid not null references public.legal_rules (id) on delete cascade,
  valid_from date not null,
  valid_to date,
  parameters jsonb not null,
  legal_basis text not null,
  source_id uuid references public.legislation_sources (id),
  priority integer not null default 100,
  approval_status text not null default 'pending_review',
  created_at timestamptz not null default now(),
  constraint legal_rule_versions_period check (valid_to is null or valid_to >= valid_from),
  constraint legal_rule_versions_priority check (priority between 0 and 1000),
  constraint legal_rule_versions_status_check check (approval_status in ('draft', 'pending_review', 'approved')),
  constraint legal_rule_versions_basis_length check (char_length(btrim(legal_basis)) between 2 and 600)
);

comment on table public.legal_rule_versions is
  'Versão do catálogo. O número do limite fica aqui. O status pending_review não é um parecer da plataforma.';

create table public.organization_rule_adoptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  rule_version_id uuid not null references public.legal_rule_versions (id),
  status text not null default 'active',
  adopted_by uuid not null default auth.uid(),
  adopted_at timestamptz not null default now(),
  parameter_overrides jsonb not null default '{}'::jsonb,
  severity text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_rule_adoptions_status_check check (status in ('active', 'revoked')),
  constraint organization_rule_adoptions_severity_check check (severity in ('info', 'attention', 'critical'))
);

create unique index organization_rule_adoptions_one_active
  on public.organization_rule_adoptions (organization_id, rule_version_id)
  where status = 'active';

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  establishment_id uuid references public.establishments (id) on delete cascade,
  holiday_date date not null,
  name text not null,
  source text not null,
  created_at timestamptz not null default now(),
  constraint holidays_name_length check (char_length(btrim(name)) between 2 and 160),
  constraint holidays_source_length check (char_length(btrim(source)) between 2 and 80)
);

create unique index holidays_org_date
  on public.holidays (organization_id, holiday_date)
  where establishment_id is null;

create unique index holidays_establishment_date
  on public.holidays (establishment_id, holiday_date)
  where establishment_id is not null;

create table public.compliance_analyses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_version_id uuid not null references public.schedule_versions (id) on delete restrict,
  period_start date not null,
  period_end date not null,
  rules_as_of date not null,
  status text not null,
  summary jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint compliance_analyses_status_check check (status in ('completed', 'failed')),
  constraint compliance_analyses_period check (period_end >= period_start)
);

create table public.compliance_occurrences (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.compliance_analyses (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid references public.employees (id) on delete restrict,
  work_date date,
  class text not null,
  severity text not null,
  rule_version_id uuid references public.legal_rule_versions (id),
  code text not null,
  message text not null,
  measured jsonb not null default '{}'::jsonb,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  constraint compliance_occurrences_class_check check (
    class in ('labor_rule', 'contract', 'allocation', 'parameterization', 'adoption_conflict')
  ),
  constraint compliance_occurrences_severity_check check (severity in ('info', 'attention', 'critical')),
  constraint compliance_occurrences_status_check check (status = 'open'),
  constraint compliance_occurrences_message_length check (char_length(message) between 2 and 500)
);

create index compliance_occurrences_analysis_idx
  on public.compliance_occurrences (analysis_id, class, severity);

create or replace function private.freeze_compliance()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'compliance analysis is immutable';
end;
$$;

create trigger compliance_analyses_freeze
  before update or delete on public.compliance_analyses
  for each row
  execute function private.freeze_compliance();

create trigger compliance_occurrences_freeze
  before update or delete on public.compliance_occurrences
  for each row
  execute function private.freeze_compliance();

insert into public.legislation_sources (id, title, source_type, official_url, published_on)
values (
  '11111111-1111-4111-8111-0000000000aa',
  'Consolidação das Leis do Trabalho',
  'statute',
  'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm',
  '1943-05-01'
);

insert into public.legal_rules (id, organization_id, code, name) values
  ('11111111-1111-4111-8111-000000000001', null, 'daily_work_minutes', 'Jornada diária'),
  ('11111111-1111-4111-8111-000000000002', null, 'weekly_work_minutes', 'Jornada semanal'),
  ('11111111-1111-4111-8111-000000000003', null, 'intra_shift_break', 'Intervalo na jornada'),
  ('11111111-1111-4111-8111-000000000004', null, 'inter_shift_rest', 'Descanso entre jornadas'),
  ('11111111-1111-4111-8111-000000000005', null, 'weekly_rest', 'Descanso semanal'),
  ('11111111-1111-4111-8111-000000000006', null, 'sunday_work', 'Trabalho no domingo'),
  ('11111111-1111-4111-8111-000000000007', null, 'holiday_work', 'Trabalho em feriado'),
  ('11111111-1111-4111-8111-000000000008', null, 'night_work_window', 'Janela noturna'),
  ('11111111-1111-4111-8111-000000000009', null, 'consecutive_work_days', 'Dias seguidos de trabalho');

insert into public.legal_rule_versions (
  id, rule_id, valid_from, valid_to, parameters, legal_basis, source_id, priority, approval_status
) values
  (
    '11111111-1111-4111-8111-000000000011',
    '11111111-1111-4111-8111-000000000001',
    '1943-05-01', null,
    '{"maxMinutes":480}'::jsonb,
    'CLT art. 58, caput: duração normal de 8 horas diárias. Semente do Bundle CLT Padrão, pendente de adoção da empresa.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000012',
    '11111111-1111-4111-8111-000000000002',
    '1943-05-01', null,
    '{"maxMinutes":2640,"weekStartWeekday":0}'::jsonb,
    'CLT art. 58, caput: 44 horas semanais. A semana deste bundle começa no domingo.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000013',
    '11111111-1111-4111-8111-000000000003',
    '1943-05-01', null,
    '{"minimumMinutes":60,"appliesFromMinutes":360}'::jsonb,
    'CLT art. 71: intervalo de 1 hora quando a jornada excede 6 horas.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000014',
    '11111111-1111-4111-8111-000000000004',
    '1943-05-01', null,
    '{"minimumMinutes":660}'::jsonb,
    'CLT art. 66: 11 horas de descanso entre jornadas.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000015',
    '11111111-1111-4111-8111-000000000005',
    '1943-05-01', null,
    '{"minimumHours":24,"weekStartWeekday":0}'::jsonb,
    'CLT art. 67: 24 horas consecutivas de descanso semanal.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000016',
    '11111111-1111-4111-8111-000000000006',
    '1943-05-01', null,
    '{"policy":"conditional"}'::jsonb,
    'CLT art. 67: o descanso semanal prefere o domingo. A adoção condicional marca o trabalho nesse dia para revisão.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000017',
    '11111111-1111-4111-8111-000000000007',
    '1943-05-01', null,
    '{"policy":"conditional"}'::jsonb,
    'CLT art. 70: feriado. A adoção condicional marca o trabalho no feriado cadastrado para revisão.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000018',
    '11111111-1111-4111-8111-000000000008',
    '1943-05-01', null,
    '{"startMinute":1320,"endMinute":300,"flagAboveMinutes":0}'::jsonb,
    'CLT art. 73: janela noturna urbana das 22 às 5 horas. O medidor conta minutos de relógio, sem a hora noturna reduzida.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000019',
    '11111111-1111-4111-8111-000000000009',
    '1943-05-01', null,
    '{"maxDays":6}'::jsonb,
    'Parâmetro operacional do bundle: acima de 6 dias seguidos. Não é um teto numerado autônomo da CLT; o descanso semanal está no art. 67.',
    '11111111-1111-4111-8111-0000000000aa', 100, 'pending_review'
  );

create or replace function public.adopt_standard_bundle(target_org uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  adopted integer;
  year_number integer;
  fixed_dates text[] := array['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'];
  fixed_names text[] := array[
    'Confraternização Universal',
    'Tiradentes',
    'Dia do Trabalho',
    'Independência do Brasil',
    'Nossa Senhora Aparecida',
    'Finados',
    'Proclamação da República',
    'Natal'
  ];
  item integer;
  holiday_on date;
begin
  if auth.uid() is null or not private.has_role(target_org, array['company_admin', 'hr_manager']) then
    raise exception 'rule adoption is restricted';
  end if;

  insert into public.organization_rule_adoptions (
    organization_id, rule_version_id, status, adopted_by, severity
  )
  select
    target_org,
    versions.id,
    'active',
    auth.uid(),
    case rules.code
      when 'daily_work_minutes' then 'critical'
      when 'weekly_work_minutes' then 'critical'
      when 'inter_shift_rest' then 'critical'
      else 'attention'
    end
  from public.legal_rule_versions as versions
  join public.legal_rules as rules on rules.id = versions.rule_id
  where rules.organization_id is null
    and versions.approval_status = 'pending_review'
    and versions.valid_to is null
    and rules.code in (
      'daily_work_minutes', 'weekly_work_minutes', 'intra_shift_break', 'inter_shift_rest',
      'weekly_rest', 'sunday_work', 'holiday_work', 'night_work_window', 'consecutive_work_days'
    )
    and not exists (
      select 1
      from public.organization_rule_adoptions as current_adoption
      where current_adoption.organization_id = target_org
        and current_adoption.rule_version_id = versions.id
        and current_adoption.status = 'active'
    );

  get diagnostics adopted = row_count;

  for year_number in extract(year from current_date)::integer .. extract(year from current_date)::integer + 2
  loop
    for item in 1 .. array_length(fixed_dates, 1)
    loop
      holiday_on := make_date(year_number, split_part(fixed_dates[item], '-', 1)::integer, split_part(fixed_dates[item], '-', 2)::integer);
      insert into public.holidays (organization_id, establishment_id, holiday_date, name, source)
      select target_org, null, holiday_on, fixed_names[item], 'catalogo-nacional-fixo'
      where not exists (
        select 1 from public.holidays
        where organization_id = target_org
          and establishment_id is null
          and holiday_date = holiday_on
      );
    end loop;
  end loop;

  return adopted;
end;
$$;

create or replace function public.save_compliance_analysis(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  version_id uuid;
  org_id uuid;
  analysis_id uuid;
  occurrence jsonb;
  analysis_status text;
begin
  version_id := (payload ->> 'schedule_version_id')::uuid;
  analysis_status := payload ->> 'status';
  if analysis_status not in ('completed', 'failed') then
    raise exception 'compliance status is invalid';
  end if;

  select organization_id into org_id from public.schedule_versions where id = version_id;
  if org_id is null or not private.has_role(org_id, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'compliance run is restricted';
  end if;
  if analysis_status = 'failed' and jsonb_array_length(coalesce(payload -> 'occurrences', '[]'::jsonb)) > 0 then
    raise exception 'compliance status is invalid';
  end if;

  insert into public.compliance_analyses (
    organization_id, schedule_version_id, period_start, period_end, rules_as_of, status, summary, created_by
  )
  select
    org_id,
    version_id,
    period_start,
    period_end,
    (payload ->> 'rules_as_of')::date,
    analysis_status,
    coalesce(payload -> 'summary', '{}'::jsonb),
    auth.uid()
  from public.schedule_versions
  where id = version_id
  returning id into analysis_id;

  for occurrence in select value from jsonb_array_elements(coalesce(payload -> 'occurrences', '[]'::jsonb))
  loop
    insert into public.compliance_occurrences (
      analysis_id, organization_id, employee_id, work_date, class, severity, rule_version_id, code, message, measured
    ) values (
      analysis_id,
      org_id,
      nullif(occurrence ->> 'employee_id', '')::uuid,
      nullif(occurrence ->> 'work_date', '')::date,
      occurrence ->> 'class',
      occurrence ->> 'severity',
      nullif(occurrence ->> 'rule_version_id', '')::uuid,
      occurrence ->> 'code',
      occurrence ->> 'message',
      coalesce(occurrence -> 'measured', '{}'::jsonb)
    );
  end loop;

  return analysis_id;
end;
$$;

revoke all on function private.freeze_compliance() from public, anon;
revoke all on function public.adopt_standard_bundle(uuid) from public, anon;
revoke all on function public.save_compliance_analysis(jsonb) from public, anon;
grant execute on function private.freeze_compliance() to authenticated;
grant execute on function public.adopt_standard_bundle(uuid) to authenticated;
grant execute on function public.save_compliance_analysis(jsonb) to authenticated;

alter table public.legislation_sources enable row level security;
alter table public.legal_rules enable row level security;
alter table public.legal_rule_versions enable row level security;
alter table public.organization_rule_adoptions enable row level security;
alter table public.holidays enable row level security;
alter table public.compliance_analyses enable row level security;
alter table public.compliance_occurrences enable row level security;

alter table public.legislation_sources force row level security;
alter table public.legal_rules force row level security;
alter table public.legal_rule_versions force row level security;
alter table public.organization_rule_adoptions force row level security;
alter table public.holidays force row level security;
alter table public.compliance_analyses force row level security;
alter table public.compliance_occurrences force row level security;

revoke all on table public.legislation_sources from public, anon;
revoke all on table public.legal_rules from public, anon;
revoke all on table public.legal_rule_versions from public, anon;
revoke all on table public.organization_rule_adoptions from public, anon;
revoke all on table public.holidays from public, anon;
revoke all on table public.compliance_analyses from public, anon;
revoke all on table public.compliance_occurrences from public, anon;

grant select on table public.legislation_sources to authenticated, service_role;
grant select on table public.legal_rules to authenticated, service_role;
grant select on table public.legal_rule_versions to authenticated, service_role;
grant select, insert, update on table public.organization_rule_adoptions to authenticated;
grant select, insert, update, delete on table public.organization_rule_adoptions to service_role;
grant select, insert, delete on table public.holidays to authenticated;
grant select, insert, update, delete on table public.holidays to service_role;
grant select, insert on table public.compliance_analyses to authenticated;
grant select, insert, update, delete on table public.compliance_analyses to service_role;
grant select, insert on table public.compliance_occurrences to authenticated;
grant select, insert, update, delete on table public.compliance_occurrences to service_role;

create policy legislation_sources_select
  on public.legislation_sources for select to authenticated using (true);

create policy legal_rules_select
  on public.legal_rules for select to authenticated
  using (organization_id is null or private.is_member(organization_id));

create policy legal_rule_versions_select
  on public.legal_rule_versions for select to authenticated
  using (
    exists (
      select 1 from public.legal_rules
      where legal_rules.id = rule_id
        and (legal_rules.organization_id is null or private.is_member(legal_rules.organization_id))
    )
  );

create policy organization_rule_adoptions_select
  on public.organization_rule_adoptions for select to authenticated
  using (private.is_member(organization_id));

create policy organization_rule_adoptions_insert
  on public.organization_rule_adoptions for insert to authenticated
  with check (
    status = 'active'
    and adopted_by = auth.uid()
    and private.has_role(organization_id, array['company_admin', 'hr_manager'])
  );

create policy organization_rule_adoptions_update
  on public.organization_rule_adoptions for update to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']))
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy holidays_select
  on public.holidays for select to authenticated
  using (private.is_member(organization_id));

create policy holidays_insert
  on public.holidays for insert to authenticated
  with check (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy holidays_delete
  on public.holidays for delete to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy compliance_analyses_select
  on public.compliance_analyses for select to authenticated
  using (private.is_member(organization_id));

create policy compliance_analyses_insert
  on public.compliance_analyses for insert to authenticated
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and created_by = auth.uid()
  );

create policy compliance_occurrences_select
  on public.compliance_occurrences for select to authenticated
  using (private.is_member(organization_id));

create policy compliance_occurrences_insert
  on public.compliance_occurrences for insert to authenticated
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager', 'hr_analyst'])
    and exists (
      select 1 from public.compliance_analyses
      where compliance_analyses.id = analysis_id
        and compliance_analyses.organization_id = compliance_occurrences.organization_id
    )
  );
