-- A tela de conformidade lê só a EC 141/2026.
-- A duração diária de 8 horas passa a ter versão própria, com a mesma data da fase de 42 horas.
-- O bundle antigo permanece no catálogo para o histórico. A adoção da jornada inclui esta versão.

insert into public.legal_rule_versions (
  id, rule_id, valid_from, valid_to, parameters, legal_basis, source_id, priority, approval_status
) values (
  '11111111-1111-4111-8111-000000000024',
  '11111111-1111-4111-8111-000000000001',
  '2026-12-16', null,
  '{"maxMinutes":480}'::jsonb,
  'EC 141/2026, art. 7º, XIII: a duração normal não supera 8 horas diárias. A compensação acima desse teto depende de acordo ou convenção coletiva. Semente pendente de adoção.',
  '11111111-1111-4111-8111-0000000000ab', 200, 'pending_review'
);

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
        '11111111-1111-4111-8111-000000000022',
        '11111111-1111-4111-8111-000000000024'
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
    '11111111-1111-4111-8111-000000000024',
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
