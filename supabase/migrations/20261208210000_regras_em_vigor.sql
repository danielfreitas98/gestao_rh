-- A aplicação lê a CLT e a EC 141/2026 pela data.
-- O catálogo guarda os mesmos números: duração normal, teto de 2 horas extras,
-- intervalo do art. 71, dois descansos e hora noturna reduzida.

update public.legal_rule_versions
set
  parameters = '{"maxMinutes":600,"ordinaryMinutes":480}'::jsonb,
  legal_basis = 'CF art. 7º, XIII, na redação anterior à EC 141/2026, e CLT arts. 58 e 59: até 15/12/2026 a duração normal é de 8 horas. Até 2 horas extras dependem de acordo escrito. Acima de 10 horas, a jornada excede o art. 59.'
where id = '11111111-1111-4111-8111-000000000011';

update public.legal_rule_versions
set legal_basis = 'CF art. 7º, XIII, na redação anterior à EC 141/2026: até 15/12/2026 a duração normal é de 44 horas semanais. A semana começa no domingo.'
where id = '11111111-1111-4111-8111-000000000012';

update public.legal_rule_versions
set
  parameters = '{"minimumMinutes":60,"appliesFromMinutes":360,"appliesWhen":"above","measuredOn":"work","shortMinimumMinutes":15,"shortAppliesAboveMinutes":240,"maximumMinutes":120}'::jsonb,
  legal_basis = 'CLT art. 71: acima de 4 horas até 6 horas de trabalho, intervalo de 15 minutos. Acima de 6 horas, intervalo de 1 hora e no máximo 2 horas.'
where id = '11111111-1111-4111-8111-000000000013';

update public.legal_rule_versions
set
  parameters = '{"minimumHours":24,"weekStartWeekday":0,"minimumDays":1,"preferSunday":true}'::jsonb,
  legal_basis = 'CLT art. 67: até 15/12/2026, 24 horas consecutivas de descanso semanal, de preferência no domingo.'
where id = '11111111-1111-4111-8111-000000000015';

update public.legal_rule_versions
set legal_basis = 'CLT art. 67 e EC 141/2026, art. 7º, XV: o repouso prefere o domingo. Trabalho nesse dia fica para revisão.'
where id = '11111111-1111-4111-8111-000000000016';

update public.legal_rule_versions
set legal_basis = 'CLT art. 70 e Lei nº 605/1949: trabalho no feriado fica para revisão. Entram os feriados nacionais fixos e a Sexta-feira da Paixão.'
where id = '11111111-1111-4111-8111-000000000017';

update public.legal_rule_versions
set
  parameters = '{"startMinute":1320,"endMinute":300,"flagAboveMinutes":0,"countsReducedHour":true}'::jsonb,
  legal_basis = 'CLT art. 73: janela urbana das 22 às 5 horas. A hora noturna de 52 min 30 s entra na jornada diária e na semanal. O adicional noturno não é calculado nesta leitura.'
where id = '11111111-1111-4111-8111-000000000018';

update public.legal_rule_versions
set
  parameters = '{"minimumHours":24,"weekStartWeekday":0,"minimumDays":2,"preferSunday":true}'::jsonb,
  legal_basis = 'EC 141/2026, art. 7º, XV, e Portaria MTE nº 2.041/2026: a partir de 16/12/2026 são dois descansos de 24 horas, um deles de preferência no domingo.'
where id = '11111111-1111-4111-8111-000000000023';

update public.legal_rule_versions
set
  valid_to = '2027-12-15',
  parameters = '{"maxMinutes":624,"ordinaryMinutes":504}'::jsonb,
  legal_basis = 'EC 141/2026, art. 7º, XIII, e liminar do STF nas ADIs 8041 e 8042: de 16/12/2026 a 15/12/2027 a distribuição ordinária vai até 8h24, sem adicional sobre esses 24 minutos. O que passa disso segue a hora extra do art. 59, até 2 horas além das 8h24.'
where id = '11111111-1111-4111-8111-000000000024';

insert into public.legal_rule_versions (
  id, rule_id, valid_from, valid_to, parameters, legal_basis, source_id, priority, approval_status
)
values (
  '11111111-1111-4111-8111-000000000025',
  '11111111-1111-4111-8111-000000000001',
  '2027-12-16', null,
  '{"maxMinutes":600,"ordinaryMinutes":480}'::jsonb,
  'EC 141/2026, art. 7º, XIII, e CLT art. 59: a partir de 16/12/2027 a duração normal é de 8 horas. Até 2 horas extras dependem de acordo escrito.',
  '11111111-1111-4111-8111-0000000000ab', 200, 'pending_review'
)
on conflict (id) do nothing;

create or replace function public.delete_schedule_draft(target_schedule uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  draft_id uuid;
  org_id uuid;
begin
  select organization_id into org_id from public.schedules where id = target_schedule;
  if org_id is null or auth.uid() is null or not private.has_role(org_id, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'schedule draft delete is restricted';
  end if;

  select id into draft_id
  from public.schedule_versions
  where schedule_id = target_schedule and status = 'draft';

  if draft_id is null then
    raise exception 'schedule draft is missing';
  end if;

  delete from public.schedule_assignments where schedule_version_id = draft_id;
  delete from public.schedule_days where schedule_version_id = draft_id;
  delete from public.shift_definitions where schedule_version_id = draft_id;
  delete from public.schedule_versions where id = draft_id and status = 'draft';

  if not exists (select 1 from public.schedule_versions where schedule_id = target_schedule) then
    delete from public.schedules where id = target_schedule;
  end if;
end;
$$;

revoke all on function public.delete_schedule_draft(uuid) from public, anon;
grant execute on function public.delete_schedule_draft(uuid) to authenticated;
