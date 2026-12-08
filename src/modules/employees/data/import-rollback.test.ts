import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const userA = "11111111-1111-4111-8111-111111111111";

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

async function become(userId: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
}

describe("importação atômica", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(bootstrap);
    for (const file of [
      "supabase/migrations/20261207210000_profiles.sql",
      "supabase/migrations/20261208015500_profiles_service_role.sql",
      "supabase/migrations/20261208023000_company_and_employees.sql",
      "supabase/migrations/20261208041000_import_employee_batch.sql",
    ]) {
      await db.exec(readFileSync(path.join(root, file), "utf8"));
    }

    await db.exec(
      `insert into auth.users (id, raw_user_meta_data) values ('${userA}', '{}'::jsonb)`,
    );
    await become(userA);
    const created = await db.query<{ id: string }>(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização A', '11222333000181')
      returning id
    `);
    orgA = created.rows[0].id;
    const employee = await db.query<{ id: string }>(`
      insert into public.employees (organization_id, registration, name, hire_date)
      values ('${orgA}', '10', 'Já cadastrada', '2026-01-01')
      returning id
    `);
    await db.exec(`
      insert into public.employee_cpf (organization_id, employee_id, cpf)
      values ('${orgA}', '${employee.rows[0].id}', '12345678901')
    `);
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it("desfaz a leva inteira quando um CPF da leva já existe", async () => {
    await become(userA);
    const payload = JSON.stringify([
      {
        line: 2,
        registration: "20",
        name: "Nova Pessoa",
        cpf: "10987654321",
        hire_date: "2026-02-01",
        status: "active",
        contract: null,
      },
      {
        line: 3,
        registration: "21",
        name: "CPF repetido",
        cpf: "12345678901",
        hire_date: "2026-02-01",
        status: "active",
        contract: null,
      },
    ]);

    await expect(
      db.query(
        "select public.import_employee_batch($1, $2::jsonb)",
        [orgA, payload],
      ),
    ).rejects.toThrow(/duplicate value at line 3/i);

    const employees = await db.query("select id from public.employees");
    const documents = await db.query("select cpf from public.employee_cpf");
    expect(employees.rows).toHaveLength(1);
    expect(documents.rows).toHaveLength(1);
  });

  it("grava todas as linhas quando a leva inteira é válida", async () => {
    await become(userA);
    const payload = JSON.stringify([
      {
        line: 2,
        registration: "30",
        name: "Carla",
        cpf: "11122233344",
        hire_date: "2026-03-01",
        status: "active",
        contract: {
          contract_type: "prazo indeterminado",
          regime: "tempo integral",
          weekly_minutes: 2640,
          daily_minutes: 480,
          valid_from: "2026-03-01",
        },
      },
    ]);

    const imported = await db.query<{ import_employee_batch: number }>(
      "select public.import_employee_batch($1, $2::jsonb)",
      [orgA, payload],
    );
    const employees = await db.query("select id from public.employees");

    expect(imported.rows[0].import_employee_batch).toBe(1);
    expect(employees.rows).toHaveLength(2);
  });
});
