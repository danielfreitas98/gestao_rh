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
let organizationId = "";
let establishmentId = "";
let employeeId = "";

async function become(userId: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
}

describe("ponto, férias e AFD", () => {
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
      "supabase/migrations/20261208093000_attendance.sql",
      "supabase/migrations/20261208120000_jornada_5x2.sql",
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
      values ('Organização Ponto', '11222333000181')
      returning id
    `);
    organizationId = org.rows[0].id;
    const establishment = await db.query<{ id: string }>(`
      insert into public.establishments (organization_id, name, timezone)
      values ('${organizationId}', 'Matriz', 'America/Sao_Paulo')
      returning id
    `);
    establishmentId = establishment.rows[0].id;
    const employee = await db.query<{ id: string }>(`
      insert into public.employees (organization_id, establishment_id, registration, name, hire_date)
      values ('${organizationId}', '${establishmentId}', '100', 'Ana', '2026-01-01')
      returning id
    `);
    employeeId = employee.rows[0].id;
    await db.exec(`
      insert into public.employee_cpf (organization_id, employee_id, cpf)
      values ('${organizationId}', '${employeeId}', '52998224725')
    `);
    await db.exec("reset role");
    await db.exec(`
      insert into public.organization_users (organization_id, user_id, role, status)
      values ('${organizationId}', '${analyst}', 'hr_analyst', 'active')
    `);
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  it("grava férias sem motivo e marca dentro ou fora do raio sem foto", async () => {
    const columns = await db.query<{ column_name: string }>(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and (
          (table_name = 'employee_absences' and column_name in ('reason', 'cid', 'notes'))
          or (table_name = 'attendance_records' and column_name in ('photo', 'foto', 'image'))
        )
    `);
    expect(columns.rows).toEqual([]);

    await become(admin);
    await db.query("select public.save_employee_absence($1, 'vacation', '2026-07-01', '2026-07-10')", [employeeId]);
    await db.query("select public.save_geofence($1, -23.55, -46.63, 200)", [establishmentId]);
    await db.query("select public.link_employee_account($1, 'admin@empresa.test')", [employeeId]);
    await db.query("select public.acknowledge_location_notice($1, '2026-12-08')", [employeeId]);

    const inside = await db.query<{ id: string }>("select public.record_attendance_punch($1, 'in', -23.55, -46.63) as id", [employeeId]);
    const outside = await db.query<{ id: string }>("select public.record_attendance_punch($1, 'out', -23.00, -46.63) as id", [employeeId]);
    const statuses = await db.query<{ id: string; approval_status: string }>(`
      select id, approval_status from public.attendance_records order by recorded_at
    `);
    expect(statuses.rows.find((row) => row.id === inside.rows[0].id)?.approval_status).toBe("aprovado");
    expect(statuses.rows.find((row) => row.id === outside.rows[0].id)?.approval_status).toBe("fora_do_raio");

    await db.exec("reset role");
    await expect(db.query(`update public.attendance_records set latitude = 0 where id = '${inside.rows[0].id}'`)).rejects.toThrow(/attendance record is immutable/i);

    await become(outsider);
    const hidden = await db.query<{ total: number }>(`select count(*)::int as total from public.attendance_records`);
    expect(hidden.rows[0].total).toBe(0);
  });

  it("rejeita o lote inteiro quando um CPF do AFD não existe", async () => {
    await become(analyst);
    const rejected = await db.query<{ status: string; message: string }>(
      "select result ->> 'status' as status, result ->> 'message' as message from public.import_afd_batch($1, 'AFD.txt', $2::jsonb) as result",
      [organizationId, JSON.stringify([{ nsr: "1", cpf: "10987654321", recorded_at: "2026-06-15T11:00:00Z" }])],
    );
    expect(rejected.rows[0]).toMatchObject({ status: "rejected", message: "afd cpf was not found" });

    const imported = await db.query<{ status: string; total: number }>(
      "select result ->> 'status' as status, (result ->> 'count')::int as total from public.import_afd_batch($1, 'AFD.txt', $2::jsonb) as result",
      [organizationId, JSON.stringify([{ nsr: "2", cpf: "52998224725", recorded_at: "2026-06-15T11:00:00Z" }])],
    );
    expect(imported.rows[0]).toMatchObject({ status: "imported", total: 1 });
    const marks = await db.query<{ total: number }>(`
      select count(*)::int as total from public.attendance_records where origin = 'afd'
    `);
    expect(marks.rows[0].total).toBe(1);
    const people = await db.query<{ total: number }>("select count(*)::int as total from public.employees");
    expect(people.rows[0].total).toBe(1);
  });
});
