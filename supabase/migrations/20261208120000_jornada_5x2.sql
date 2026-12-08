-- Jornada 5x2 da EC 141/2026. Os tetos ficam no catálogo, pendentes de adoção.
-- O Bundle CLT Padrão continua nas nove versões originais e não absorve estas fases.

insert into public.legislation_sources (id, title, source_type, official_url, published_on)
values
  (
    '11111111-1111-4111-8111-0000000000ab',
    'Emenda Constitucional nº 141/2026',
    'statute',
    'https://www.camara.leg.br/noticias/1311797-congresso-promulga-emenda-que-acaba-com-escala-6x1',
    '2026-10-16'
  ),
  (
    '11111111-1111-4111-8111-0000000000ac',
    'Decreto nº 13.173/2026',
    'statute',
    'https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/perguntas-frequentes/escala-5x2/ja-esta-valendo',
    '2026-11-25'
  ),
  (
    '11111111-1111-4111-8111-0000000000ad',
    'Portaria MTE nº 2.041/2026',
    'statute',
    'https://www.gov.br/trabalho-e-emprego/pt-br/noticias-e-conteudo/2026/novembro/governo-federal-publica-portaria-com-regras-complementares-para-aplicacao-da-escala-5x2',
    '2026-11-23'
  );

insert into public.legal_rule_versions (
  id, rule_id, valid_from, valid_to, parameters, legal_basis, source_id, priority, approval_status
) values
  (
    '11111111-1111-4111-8111-000000000021',
    '11111111-1111-4111-8111-000000000002',
    '2026-12-16', '2027-12-15',
    '{"maxMinutes":2520,"weekStartWeekday":0}'::jsonb,
    'EC 141/2026 e Decreto nº 13.173/2026: de 16/12/2026 a 15/12/2027 a duração normal fica em 42 horas semanais. A semana começa no domingo. Semente pendente de adoção.',
    '11111111-1111-4111-8111-0000000000ac', 200, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000022',
    '11111111-1111-4111-8111-000000000002',
    '2027-12-16', null,
    '{"maxMinutes":2400,"weekStartWeekday":0}'::jsonb,
    'EC 141/2026 e Decreto nº 13.173/2026: a partir de 16/12/2027 a duração normal fica em 40 horas semanais. A semana começa no domingo. Semente pendente de adoção.',
    '11111111-1111-4111-8111-0000000000ac', 200, 'pending_review'
  ),
  (
    '11111111-1111-4111-8111-000000000023',
    '11111111-1111-4111-8111-000000000005',
    '2026-12-16', null,
    '{"minimumHours":24,"weekStartWeekday":0,"minimumDays":2}'::jsonb,
    'EC 141/2026 e Portaria MTE nº 2.041/2026: a partir de 16/12/2026 são dois descansos semanais de 24 horas, um deles de preferência no domingo. Semente pendente de adoção.',
    '11111111-1111-4111-8111-0000000000ad', 200, 'pending_review'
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
    and versions.id in (
      '11111111-1111-4111-8111-000000000011',
      '11111111-1111-4111-8111-000000000012',
      '11111111-1111-4111-8111-000000000013',
      '11111111-1111-4111-8111-000000000014',
      '11111111-1111-4111-8111-000000000015',
      '11111111-1111-4111-8111-000000000016',
      '11111111-1111-4111-8111-000000000017',
      '11111111-1111-4111-8111-000000000018',
      '11111111-1111-4111-8111-000000000019'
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

create or replace function public.adopt_jornada_5x2(target_org uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  adopted integer;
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
    case
      when versions.id in (
        '11111111-1111-4111-8111-000000000021',
        '11111111-1111-4111-8111-000000000022'
      ) then 'critical'
      when rules.code = 'daily_work_minutes' then 'critical'
      when rules.code = 'inter_shift_rest' then 'critical'
      else 'attention'
    end
  from public.legal_rule_versions as versions
  join public.legal_rules as rules on rules.id = versions.rule_id
  where versions.id in (
    '11111111-1111-4111-8111-000000000021',
    '11111111-1111-4111-8111-000000000022',
    '11111111-1111-4111-8111-000000000023',
    '11111111-1111-4111-8111-000000000011',
    '11111111-1111-4111-8111-000000000013',
    '11111111-1111-4111-8111-000000000014',
    '11111111-1111-4111-8111-000000000016',
    '11111111-1111-4111-8111-000000000017',
    '11111111-1111-4111-8111-000000000018',
    '11111111-1111-4111-8111-000000000019'
  )
  and not exists (
    select 1
    from public.organization_rule_adoptions as current_adoption
    where current_adoption.organization_id = target_org
      and current_adoption.rule_version_id = versions.id
      and current_adoption.status = 'active'
  );

  get diagnostics adopted = row_count;
  return adopted;
end;
$$;

create or replace function public.create_proposed_schedule(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  created_id uuid;
  version_id uuid;
  assignment jsonb;
  day_id uuid;
  day_org uuid;
  person_id uuid;
begin
  created_id := public.create_schedule_draft(payload);

  select schedule_versions.id into version_id
  from public.schedule_versions
  where schedule_versions.schedule_id = created_id
    and schedule_versions.status = 'draft'
  order by schedule_versions.version_number desc
  limit 1;

  if version_id is null then
    raise exception 'schedule day is invalid';
  end if;

  for assignment in select value from jsonb_array_elements(coalesce(payload -> 'assignments', '[]'::jsonb))
  loop
    person_id := (assignment ->> 'employee_id')::uuid;
    select schedule_days.id, schedule_days.organization_id into day_id, day_org
    from public.schedule_days
    where schedule_version_id = version_id
      and work_date = (assignment ->> 'work_date')::date
      and day_kind = 'work';

    if day_id is null or day_org is null or person_id is null then
      raise exception 'schedule day is invalid';
    end if;

    insert into public.schedule_assignments (organization_id, schedule_day_id, employee_id)
    values (day_org, day_id, person_id);
  end loop;

  return created_id;
end;
$$;

revoke all on function public.adopt_jornada_5x2(uuid) from public, anon;
revoke all on function public.create_proposed_schedule(jsonb) from public, anon;
grant execute on function public.adopt_jornada_5x2(uuid) to authenticated;
grant execute on function public.create_proposed_schedule(jsonb) to authenticated;
