import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const admin = "11111111-1111-4111-8111-111111111111";
const analyst = "33333333-3333-4333-8333-333333333333";
const outsider = "88888888-8888-4888-8888-888888888888";

const bootstrap = `
  create schema if not exists auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb
  );
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create function auth.uid()
  returns uuid
  language sql
  stable
  as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

let db: PGlite;
let versionId = "";
let dayId = "";
let employeeId = "";

async function become(userId: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
}

describe("simulador persistido", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(bootstrap);
    for (const file of [
      "supabase/migrations/20261207210000_profiles.sql",
      "supabase/migrations/20261208015500_profiles_service_role.sql",
      "supabase/migrations/20261208023000_company_and_employees.sql",
      "supabase/migrations/20261208041000_import_employee_batch.sql",
      "supabase/migrations/20261208053000_schedules.sql",
      "supabase/migrations/20261208064000_organization_invites.sql",
      "supabase/migrations/20261208070000_compliance.sql",
      "supabase/migrations/20261208081000_simulations.sql",
    ]) {
      await db.exec(readFileSync(path.join(root, file), "utf8"));
    }
    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${admin}', 'admin@empresa.test', '{}'::jsonb),
        ('${analyst}', 'analista@empresa.test', '{}'::jsonb),
        ('${outsider}', 'fora@empresa.test', '{}'::jsonb)
    `);
    await become(admin);
    const org = await db.query<{ id: string }>(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização A', '11222333000181')
      returning id
    `);
    const establishment = await db.query<{ id: string }>(`
      insert into public.establishments (organization_id, name, timezone)
      values ('${org.rows[0].id}', 'Matriz', 'America/Sao_Paulo')
      returning id
    `);
    const employee = await db.query<{ id: string }>(`
      insert into public.employees (organization_id, establishment_id, registration, name, hire_date)
      values ('${org.rows[0].id}', '${establishment.rows[0].id}', '100', 'Ana', '2026-01-01')
      returning id
    `);
    employeeId = employee.rows[0].id;
    const created = await db.query<{ id: string }>(
      "select public.create_schedule_draft($1::jsonb) as id",
      [JSON.stringify({
        name: "Escala real",
        establishment_id: establishment.rows[0].id,
        period_start: "2026-06-15",
        period_end: "2026-06-15",
        minimum_rest_minutes: 660,
        pattern: "fixed_shift",
        pattern_snapshot: {},
        shifts: [{ key: "turno", name: "Manha", start_minute: 480, end_minute: 1020, break_minutes: 60 }],
        days: [{ work_date: "2026-06-15", day_kind: "work", shift_key: "turno" }],
      })],
    );
    const version = await db.query<{ id: string; day_id: string }>(`
      select versions.id, days.id as day_id
      from public.schedule_versions as versions
      join public.schedule_days as days on days.schedule_version_id = versions.id
      where versions.schedule_id = '${created.rows[0].id}'
    `);
    versionId = version.rows[0].id;
    dayId = version.rows[0].day_id;
    await db.exec(`
      insert into public.schedule_assignments (schedule_day_id, employee_id)
      values ('${dayId}', '${employeeId}')
    `);
    await db.exec("reset role");
    await db.exec(`
      insert into public.organization_users (organization_id, user_id, role, status)
      values ('${org.rows[0].id}', '${analyst}', 'hr_analyst', 'active')
    `);
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  it("grava o cenário sem mexer na alocação da escala", async () => {
    const before = await db.query<{ total: number; status: string; people: number }>(`
      select
        (select count(*) from public.schedule_assignments where schedule_version_id = '${versionId}')::int as total,
        (select status from public.schedule_versions where id = '${versionId}') as status,
        (select count(*) from public.employees)::int as people
    `);

    await become(analyst);
    await expect(
      db.query("select public.save_simulation($1::jsonb)", [JSON.stringify({
        schedule_version_id: versionId,
        name: "Cenário do analista",
        assumptions: {},
        summary: {},
        occurrences: {},
      })]),
    ).rejects.toThrow(/simulation save is restricted/i);

    await become(admin);
    const saved = await db.query<{ id: string }>(
      "select public.save_simulation($1::jsonb) as id",
      [JSON.stringify({
        schedule_version_id: versionId,
        name: "Mais uma pessoa",
        assumptions: { hourlyCents: 2500 },
        summary: { coverage: { covered: 1, slots: 1 } },
        occurrences: { added: [], removed: [] },
      })],
    );
    expect(saved.rows[0].id).toBeTruthy();

    const after = await db.query<{ total: number; status: string; people: number }>(`
      select
        (select count(*) from public.schedule_assignments where schedule_version_id = '${versionId}')::int as total,
        (select status from public.schedule_versions where id = '${versionId}') as status,
        (select count(*) from public.employees)::int as people
    `);
    expect(after.rows[0]).toEqual(before.rows[0]);
    expect(after.rows[0].total).toBe(1);
    expect(after.rows[0].people).toBe(1);

    await db.exec("reset role");
    await expect(
      db.query(`update public.simulation_scenarios set name = 'Outro' where id = '${saved.rows[0].id}'`),
    ).rejects.toThrow(/simulation scenario is immutable/i);

    await become(outsider);
    const hidden = await db.query<{ total: number }>(`
      select count(*)::int as total from public.simulation_scenarios where id = '${saved.rows[0].id}'
    `);
    expect(hidden.rows[0].total).toBe(0);
  });
});
