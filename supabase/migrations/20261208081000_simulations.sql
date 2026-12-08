-- Fase 5. O cenário e o resultado ficam ao lado da escala.
-- A função só insere estas duas tabelas. A versão publicada não é atualizada.

create table public.simulation_scenarios (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  schedule_version_id uuid not null references public.schedule_versions (id) on delete restrict,
  name text not null,
  assumptions jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint simulation_scenarios_name_length check (char_length(btrim(name)) between 2 and 160)
);

create table public.simulation_results (
  id uuid primary key default gen_random_uuid(),
  scenario_id uuid not null references public.simulation_scenarios (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  summary jsonb not null,
  occurrences jsonb not null,
  created_at timestamptz not null default now()
);

create index simulation_scenarios_org_idx
  on public.simulation_scenarios (organization_id, created_at desc);

create or replace function private.freeze_simulation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'simulation scenario is immutable';
end;
$$;

create trigger simulation_scenarios_freeze
  before update on public.simulation_scenarios
  for each row
  execute function private.freeze_simulation();

create trigger simulation_results_freeze
  before update on public.simulation_results
  for each row
  execute function private.freeze_simulation();

create or replace function public.save_simulation(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  version_id uuid;
  org_id uuid;
  scenario_id uuid;
  scenario_name text;
begin
  version_id := (payload ->> 'schedule_version_id')::uuid;
  scenario_name := btrim(coalesce(payload ->> 'name', ''));
  if char_length(scenario_name) not between 2 and 160 then
    raise exception 'simulation name is invalid';
  end if;
  if payload -> 'assumptions' is null or jsonb_typeof(payload -> 'assumptions') <> 'object'
     or payload -> 'summary' is null or payload -> 'occurrences' is null
  then
    raise exception 'simulation result is invalid';
  end if;

  select organization_id into org_id from public.schedule_versions where id = version_id;
  if org_id is null or not private.has_role(org_id, array['company_admin', 'hr_manager']) then
    raise exception 'simulation save is restricted';
  end if;

  insert into public.simulation_scenarios (organization_id, schedule_version_id, name, assumptions, created_by)
  values (org_id, version_id, scenario_name, payload -> 'assumptions', auth.uid())
  returning id into scenario_id;

  insert into public.simulation_results (scenario_id, organization_id, summary, occurrences)
  values (scenario_id, org_id, payload -> 'summary', payload -> 'occurrences');

  return scenario_id;
end;
$$;

revoke all on function private.freeze_simulation() from public, anon;
revoke all on function public.save_simulation(jsonb) from public, anon;
grant execute on function private.freeze_simulation() to authenticated;
grant execute on function public.save_simulation(jsonb) to authenticated;

alter table public.simulation_scenarios enable row level security;
alter table public.simulation_results enable row level security;
alter table public.simulation_scenarios force row level security;
alter table public.simulation_results force row level security;

revoke all on table public.simulation_scenarios from public, anon;
revoke all on table public.simulation_results from public, anon;
grant select, insert, delete on table public.simulation_scenarios to authenticated;
grant select, insert, delete on table public.simulation_results to authenticated;
grant select, insert, update, delete on table public.simulation_scenarios to service_role;
grant select, insert, update, delete on table public.simulation_results to service_role;

create policy simulation_scenarios_select
  on public.simulation_scenarios for select to authenticated
  using (private.is_member(organization_id));

create policy simulation_scenarios_insert
  on public.simulation_scenarios for insert to authenticated
  with check (
    created_by = auth.uid()
    and private.has_role(organization_id, array['company_admin', 'hr_manager'])
  );

create policy simulation_scenarios_delete
  on public.simulation_scenarios for delete to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));

create policy simulation_results_select
  on public.simulation_results for select to authenticated
  using (private.is_member(organization_id));

create policy simulation_results_insert
  on public.simulation_results for insert to authenticated
  with check (
    private.has_role(organization_id, array['company_admin', 'hr_manager'])
    and exists (
      select 1 from public.simulation_scenarios
      where simulation_scenarios.id = scenario_id
        and simulation_scenarios.organization_id = simulation_results.organization_id
    )
  );

create policy simulation_results_delete
  on public.simulation_results for delete to authenticated
  using (private.has_role(organization_id, array['company_admin', 'hr_manager']));
