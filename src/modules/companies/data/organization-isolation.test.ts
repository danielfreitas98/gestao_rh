import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

const userA = "11111111-1111-4111-8111-111111111111";
const userB = "22222222-2222-4222-8222-222222222222";
const analyst = "33333333-3333-4333-8333-333333333333";
const viewer = "44444444-4444-4444-8444-444444444444";
const manager = "55555555-5555-4555-8555-555555555555";

const bootstrap = `
  create schema if not exists auth;
  create table auth.users (
    id uuid primary key,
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
let orgA = "";
let orgB = "";
let employeeA = "";

async function become(userId: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
}

async function asOwner(sql: string) {
  await db.exec("reset role");
  return db.query<{ id: string }>(sql);
}

describe("isolamento entre organizações", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(bootstrap);
    await db.exec(
      readFileSync(path.join(root, "supabase/migrations/20261207210000_profiles.sql"), "utf8"),
    );
    await db.exec(
      readFileSync(
        path.join(root, "supabase/migrations/20261208015500_profiles_service_role.sql"),
        "utf8",
      ),
    );
    await db.exec(
      readFileSync(
        path.join(root, "supabase/migrations/20261208023000_company_and_employees.sql"),
        "utf8",
      ),
    );

    await db.exec(`
      insert into auth.users (id, raw_user_meta_data)
      values
        ('${userA}', '{}'::jsonb),
        ('${userB}', '{}'::jsonb),
        ('${analyst}', '{}'::jsonb),
        ('${viewer}', '{}'::jsonb),
        ('${manager}', '{}'::jsonb)
    `);

    await become(userA);
    const createdA = await db.query<{ id: string }>(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização A', '11222333000181')
      returning id
    `);
    orgA = createdA.rows[0].id;

    await become(userB);
    const createdB = await db.query<{ id: string }>(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização B', '99888777000166')
      returning id
    `);
    orgB = createdB.rows[0].id;

    await become(userA);
    const employee = await db.query<{ id: string }>(`
      insert into public.employees (organization_id, registration, name, hire_date)
      values ('${orgA}', '100', 'Ana A', '2026-01-01')
      returning id
    `);
    employeeA = employee.rows[0].id;
    await db.exec(`
      insert into public.employee_cpf (organization_id, employee_id, cpf)
      values ('${orgA}', '${employeeA}', '12345678901')
    `);
    await db.exec(`
      insert into public.departments (organization_id, name)
      values ('${orgA}', 'Operação')
    `);

    await asOwner(`
      insert into public.organization_users (organization_id, user_id, role, status)
      values
        ('${orgA}', '${analyst}', 'hr_analyst', 'active'),
        ('${orgA}', '${viewer}', 'viewer', 'active'),
        ('${orgA}', '${manager}', 'hr_manager', 'active')
    `);
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it("não coloca CPF na ficha do empregado", async () => {
    const columns = await db.query<{ column_name: string }>(`
      select column_name
      from information_schema.columns
      where table_schema = 'public' and table_name = 'employees'
    `);
    expect(columns.rows.map((row) => row.column_name)).not.toContain("cpf");
  });

  it("impede a organização A de ver a organização B", async () => {
    await become(userA);
    const orgs = await db.query<{ legal_name: string }>(
      "select legal_name from public.organizations order by legal_name",
    );
    const employees = await db.query<{ name: string }>("select name from public.employees");

    expect(orgs.rows.map((row) => row.legal_name)).toEqual(["Organização A"]);
    expect(employees.rows.map((row) => row.name)).toEqual(["Ana A"]);
  });

  it("impede a organização B de ler ou gravar dado da organização A", async () => {
    await become(userB);
    const orgs = await db.query<{ id: string }>("select id from public.organizations");
    const employees = await db.query("select id from public.employees");

    expect(orgs.rows.map((row) => row.id)).toEqual([orgB]);
    expect(employees.rows).toHaveLength(0);
    await expect(
      db.exec(`
        insert into public.employees (organization_id, registration, name, hire_date)
        values ('${orgA}', '200', 'Invasão', '2026-02-01')
      `),
    ).rejects.toThrow(/row-level security/i);
  });

  it("esconde CPF e filiação do visualizador e mantém o nome visível", async () => {
    await become(viewer);
    const people = await db.query<{ name: string }>("select name from public.employees");
    const documents = await db.query("select cpf from public.employee_cpf");
    const memberships = await db.query("select id from public.employee_union_memberships");

    expect(people.rows.map((row) => row.name)).toEqual(["Ana A"]);
    expect(documents.rows).toHaveLength(0);
    expect(memberships.rows).toHaveLength(0);
  });

  it("permite ao analista ler o CPF e bloqueia a mudança de situação do vínculo", async () => {
    await become(analyst);
    const documents = await db.query<{ cpf: string }>("select cpf from public.employee_cpf");
    expect(documents.rows.map((row) => row.cpf)).toEqual(["12345678901"]);

    await expect(
      db.exec(`
        update public.employees
        set status = 'terminated'
        where id = '${employeeA}'
      `),
    ).rejects.toThrow(/employment status change is restricted/i);
  });

  it("reserva a edição de departamento ao gestor de RH e ao administrador", async () => {
    await become(analyst);
    await db.exec("update public.departments set name = 'Alterado pelo analista'");

    await become(manager);
    await db.exec("update public.departments set name = 'Operação revista'");

    await become(userA);
    const departments = await db.query<{ name: string }>("select name from public.departments");
    expect(departments.rows.map((row) => row.name)).toEqual(["Operação revista"]);
  });

  it("rejeita contrato sobreposto e não grava o CPF na auditoria", async () => {
    await become(userA);
    await db.exec(`
      insert into public.employee_contracts (
        organization_id, employee_id, contract_type, regime, weekly_minutes, daily_minutes, valid_from
      ) values (
        '${orgA}', '${employeeA}', 'prazo indeterminado', 'tempo integral', 2640, 480, '2026-01-01'
      )
    `);
    await expect(
      db.exec(`
        insert into public.employee_contracts (
          organization_id, employee_id, contract_type, regime, weekly_minutes, daily_minutes, valid_from
        ) values (
          '${orgA}', '${employeeA}', 'prazo indeterminado', 'tempo integral', 2640, 480, '2026-06-01'
        )
      `),
    ).rejects.toThrow(/overlapping contract/i);

    await db.exec(`
      update public.employee_cpf
      set cpf = '10987654321'
      where employee_id = '${employeeA}'
    `);
    const logs = await db.query<{ diff: string }>(`
      select diff::text as diff
      from public.audit_logs
      where table_name = 'employee_cpf'
    `);
    expect(logs.rows.length).toBeGreaterThan(0);
    expect(logs.rows.every((row) => !row.diff.includes("10987654321"))).toBe(true);
    expect(logs.rows.every((row) => !row.diff.includes("12345678901"))).toBe(true);

    await become(viewer);
    const visibleLogs = await db.query("select id from public.audit_logs");
    expect(visibleLogs.rows).toHaveLength(0);
  });
});
