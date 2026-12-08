-- Importação de funcionários em uma transação.
-- Qualquer falha desfaz a leva inteira. Não há atualização em massa.

create or replace function public.import_employee_batch(target_org uuid, payload jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  current_line text;
  new_employee uuid;
  inserted integer := 0;
begin
  if not private.has_role(target_org, array['company_admin', 'hr_manager', 'hr_analyst']) then
    raise exception 'import is restricted';
  end if;

  if jsonb_typeof(payload) is distinct from 'array' or jsonb_array_length(payload) = 0 then
    raise exception 'import payload is empty';
  end if;

  for item in select value from jsonb_array_elements(payload)
  loop
    current_line := coalesce(item->>'line', '?');
    begin
      insert into public.employees (
        organization_id,
        establishment_id,
        department_id,
        category_id,
        registration,
        name,
        hire_date,
        job_title,
        job_function,
        status
      ) values (
        target_org,
        nullif(item->>'establishment_id', '')::uuid,
        nullif(item->>'department_id', '')::uuid,
        nullif(item->>'category_id', '')::uuid,
        item->>'registration',
        item->>'name',
        (item->>'hire_date')::date,
        nullif(item->>'job_title', ''),
        nullif(item->>'job_function', ''),
        coalesce(nullif(item->>'status', ''), 'active')
      )
      returning id into new_employee;

      if nullif(item->>'cpf', '') is not null then
        insert into public.employee_cpf (organization_id, employee_id, cpf)
        values (target_org, new_employee, item->>'cpf');
      end if;

      if coalesce(item->'contract', 'null'::jsonb) <> 'null'::jsonb then
        insert into public.employee_contracts (
          organization_id,
          employee_id,
          contract_type,
          regime,
          weekly_minutes,
          daily_minutes,
          valid_from
        ) values (
          target_org,
          new_employee,
          item->'contract'->>'contract_type',
          item->'contract'->>'regime',
          (item->'contract'->>'weekly_minutes')::integer,
          (item->'contract'->>'daily_minutes')::integer,
          (item->'contract'->>'valid_from')::date
        );
      end if;

      inserted := inserted + 1;
    exception
      when unique_violation then
        raise exception 'duplicate value at line %', current_line;
      when others then
        raise exception 'import failed at line %', current_line;
    end;
  end loop;

  return inserted;
end;
$$;

revoke all on function public.import_employee_batch(uuid, jsonb) from public, anon;
grant execute on function public.import_employee_batch(uuid, jsonb) to authenticated;
