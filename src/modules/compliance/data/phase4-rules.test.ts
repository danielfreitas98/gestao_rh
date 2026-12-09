import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

const admin = "11111111-1111-4111-8111-111111111111";
const analyst = "33333333-3333-4333-8333-333333333333";
const viewer = "44444444-4444-4444-8444-444444444444";
const manager = "55555555-5555-4555-8555-555555555555";
const guest = "66666666-6666-4666-8666-666666666666";
const pendingUser = "99999999-9999-4999-8999-999999999999";
const later = "77777777-7777-4777-8777-777777777777";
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
let versionId = "";

async function become(userId: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
}

describe("usuários e catálogo de conformidade", () => {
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
      "supabase/migrations/20261208120000_jornada_5x2.sql",
      "supabase/migrations/20261208140000_ec141_conformidade.sql",
      "supabase/migrations/20261208210000_regras_em_vigor.sql",
    ]) {
      await db.exec(readFileSync(path.join(root, file), "utf8"));
    }

    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${admin}', 'admin@empresa.test', '{}'::jsonb),
        ('${analyst}', 'analista@empresa.test', '{}'::jsonb),
        ('${viewer}', 'leitor@empresa.test', '{}'::jsonb),
        ('${manager}', 'gestor@empresa.test', '{}'::jsonb),
        ('${guest}', 'convidado@empresa.test', '{}'::jsonb),
        ('${outsider}', 'fora@empresa.test', '{}'::jsonb)
    `);

    await become(admin);
    const org = await db.query<{ id: string }>(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização A', '11222333000181')
      returning id
    `);
    organizationId = org.rows[0].id;
    const establishment = await db.query<{ id: string }>(`
      insert into public.establishments (organization_id, name, timezone)
      values ('${organizationId}', 'Matriz', 'America/Sao_Paulo')
      returning id
    `);
    establishmentId = establishment.rows[0].id;

    await db.exec("reset role");
    await db.exec(`
      insert into public.organization_users (organization_id, user_id, role, status) values
        ('${organizationId}', '${analyst}', 'hr_analyst', 'active'),
        ('${organizationId}', '${viewer}', 'viewer', 'active'),
        ('${organizationId}', '${manager}', 'hr_manager', 'active')
    `);
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  it("grava o bundle pendente e só mede depois da adoção", async () => {
    const daily = await db.query<{ parameters: { maxMinutes: number; ordinaryMinutes: number }; approval_status: string; legal_basis: string }>(`
      select parameters, approval_status, legal_basis
      from public.legal_rule_versions
      where id = '11111111-1111-4111-8111-000000000011'
    `);
    expect(daily.rows[0].approval_status).toBe("pending_review");
    expect(daily.rows[0].parameters.maxMinutes).toBe(600);
    expect(daily.rows[0].parameters.ordinaryMinutes).toBe(480);

    const consecutive = await db.query<{ legal_basis: string }>(`
      select legal_basis from public.legal_rule_versions
      where id = '11111111-1111-4111-8111-000000000019'
    `);
    expect(consecutive.rows[0].legal_basis.toLowerCase()).toContain("operacional");

    await become(analyst);
    await expect(
      db.query("select public.adopt_standard_bundle($1::uuid)", [organizationId]),
    ).rejects.toThrow(/rule adoption is restricted/i);

    await become(admin);
    const adopted = await db.query<{ adopted: number }>(
      "select public.adopt_standard_bundle($1::uuid) as adopted",
      [organizationId],
    );
    expect(adopted.rows[0].adopted).toBe(9);
    const again = await db.query<{ adopted: number }>(
      "select public.adopt_standard_bundle($1::uuid) as adopted",
      [organizationId],
    );
    expect(again.rows[0].adopted).toBe(0);

    const holidays = await db.query<{ total: number; natal: number; carnival: number }>(`
      select count(*)::int as total,
             count(*) filter (where name = 'Natal')::int as natal,
             count(*) filter (where name ilike '%carnaval%')::int as carnival
      from public.holidays
      where organization_id = '${organizationId}'
    `);
    expect(holidays.rows[0]).toEqual({ total: 24, natal: 3, carnival: 0 });

    const phase = await db.query<{ max_minutes: number; minimum_days: number; open_phase: number }>(`
      select
        (select (parameters ->> 'maxMinutes')::int from public.legal_rule_versions where id = '11111111-1111-4111-8111-000000000022') as max_minutes,
        (select (parameters ->> 'minimumDays')::int from public.legal_rule_versions where id = '11111111-1111-4111-8111-000000000023') as minimum_days,
        (select count(*)::int from public.organization_rule_adoptions where organization_id = '${organizationId}' and rule_version_id = '11111111-1111-4111-8111-000000000022' and status = 'active') as open_phase
    `);
    expect(phase.rows[0]).toEqual({ max_minutes: 2400, minimum_days: 2, open_phase: 0 });

    await become(analyst);
    await expect(db.query("select public.adopt_jornada_5x2($1::uuid)", [organizationId])).rejects.toThrow(/rule adoption is restricted/i);

    await become(admin);
    const jornada = await db.query<{ adopted: number }>(
      "select public.adopt_jornada_5x2($1::uuid) as adopted",
      [organizationId],
    );
    const dailyPhase = await db.query<{ max_minutes: number; ordinary_minutes: number; valid_to: string; legal_basis: string }>(`
      select (parameters ->> 'maxMinutes')::int as max_minutes,
             (parameters ->> 'ordinaryMinutes')::int as ordinary_minutes,
             valid_to::text,
             legal_basis
      from public.legal_rule_versions
      where id = '11111111-1111-4111-8111-000000000024'
    `);
    expect(dailyPhase.rows[0].max_minutes).toBe(624);
    expect(dailyPhase.rows[0].ordinary_minutes).toBe(504);
    expect(dailyPhase.rows[0].valid_to).toBe("2027-12-15");
    expect(dailyPhase.rows[0].legal_basis).toContain("EC 141/2026");

    expect(jornada.rows[0].adopted).toBe(4);
    const repeated = await db.query<{ adopted: number }>(
      "select public.adopt_jornada_5x2($1::uuid) as adopted",
      [organizationId],
    );
    expect(repeated.rows[0].adopted).toBe(0);
  });

  it("convida, aceita no login e protege o último administrador", async () => {
    await become(analyst);
    await expect(
      db.query("select public.invite_organization_member($1::uuid, $2, $3)", [organizationId, "novo@empresa.test", "viewer"]),
    ).rejects.toThrow(/member invite is restricted/i);

    await become(manager);
    const linkedNow = await db.query<{ result: string }>(
      "select public.invite_organization_member($1::uuid, $2, $3) as result",
      [organizationId, "Convidado@empresa.test", "viewer"],
    );
    expect(linkedNow.rows[0].result).toBe("linked");

    const invited = await db.query<{ result: string }>(
      "select public.invite_organization_member($1::uuid, $2, $3) as result",
      [organizationId, "Pendente@empresa.test", "hr_analyst"],
    );
    expect(invited.rows[0].result).toBe("invited");
    const updated = await db.query<{ result: string }>(
      "select public.invite_organization_member($1::uuid, $2, $3) as result",
      [organizationId, "pendente@empresa.test", "viewer"],
    );
    expect(updated.rows[0].result).toBe("invited");
    const pending = await db.query<{ role: string; total: number }>(`
      select role, count(*)::int as total
      from public.organization_invites
      where organization_id = '${organizationId}' and email = 'pendente@empresa.test' and status = 'pending'
      group by role
    `);
    expect(pending.rows).toEqual([{ role: "viewer", total: 1 }]);

    await db.exec("reset role");
    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data)
      values ('${pendingUser}', 'pendente@empresa.test', '{}'::jsonb)
    `);
    await become(pendingUser);
    const accepted = await db.query<{ accepted: number }>("select public.accept_pending_invites() as accepted");
    expect(accepted.rows[0].accepted).toBe(1);
    const membership = await db.query<{ role: string }>(`
      select role from public.organization_users
      where organization_id = '${organizationId}' and user_id = '${pendingUser}' and status = 'active'
    `);
    expect(membership.rows[0].role).toBe("viewer");

    await become(manager);
    const waiting = await db.query<{ result: string }>(
      "select public.invite_organization_member($1::uuid, $2, $3) as result",
      [organizationId, "depois@empresa.test", "hr_analyst"],
    );
    expect(waiting.rows[0].result).toBe("invited");
    await db.exec("reset role");
    await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${later}', 'depois@empresa.test', '{}'::jsonb)`);
    await become(manager);
    const linked = await db.query<{ result: string }>(
      "select public.invite_organization_member($1::uuid, $2, $3) as result",
      [organizationId, "depois@empresa.test", "hr_analyst"],
    );
    expect(linked.rows[0].result).toBe("linked");
    const linkedInvite = await db.query<{ status: string }>(`
      select status from public.organization_invites
      where organization_id = '${organizationId}' and email = 'depois@empresa.test'
    `);
    expect(linkedInvite.rows[0].status).toBe("accepted");

    await become(admin);
    await expect(
      db.query(`update public.organization_users set role = 'viewer' where user_id = '${admin}'`),
    ).rejects.toThrow(/last company admin is protected/i);

    await become(viewer);
    await expect(
      db.query("select * from public.list_organization_members($1::uuid)", [organizationId]),
    ).rejects.toThrow(/member list is restricted/i);

    await become(manager);
    const members = await db.query<{ email: string }>(
      "select email from public.list_organization_members($1::uuid)",
      [organizationId],
    );
    expect(members.rows.map((row) => row.email)).toContain("admin@empresa.test");
  });

  it("grava o intervalo do turno e a análise, e esconde a análise de outra empresa", async () => {
    await become(admin);
    const created = await db.query<{ id: string }>(
      "select public.create_schedule_draft($1::jsonb) as id",
      [JSON.stringify({
        name: "Com intervalo",
        establishment_id: establishmentId,
        period_start: "2026-06-15",
        period_end: "2026-06-15",
        minimum_rest_minutes: 660,
        pattern: "fixed_shift",
        pattern_snapshot: {},
        shifts: [{ key: "turno", name: "Manha", start_minute: 480, end_minute: 1020, break_minutes: 60 }],
        days: [{ work_date: "2026-06-15", day_kind: "work", shift_key: "turno" }],
      })],
    );
    const version = await db.query<{ id: string; break_minutes: number }>(`
      select versions.id, shifts.break_minutes
      from public.schedule_versions as versions
      join public.shift_definitions as shifts on shifts.schedule_version_id = versions.id
      where versions.schedule_id = '${created.rows[0].id}'
    `);
    versionId = version.rows[0].id;
    expect(version.rows[0].break_minutes).toBe(60);

    await become(analyst);
    const saved = await db.query<{ id: string }>(
      "select public.save_compliance_analysis($1::jsonb) as id",
      [JSON.stringify({
        schedule_version_id: versionId,
        rules_as_of: "2026-12-08",
        status: "completed",
        summary: { occurrenceCount: 1 },
        occurrences: [{
          class: "parameterization",
          severity: "info",
          code: "daily_work_minutes",
          message: "Regra ainda não coberta neste teste.",
          measured: {},
        }],
      })],
    );
    const analysisId = saved.rows[0].id;

    await become(viewer);
    await expect(
      db.query("select public.save_compliance_analysis($1::jsonb)", [JSON.stringify({
        schedule_version_id: versionId,
        rules_as_of: "2026-12-08",
        status: "failed",
        summary: {},
        occurrences: [],
      })]),
    ).rejects.toThrow(/compliance run is restricted/i);

    await db.exec("reset role");
    await expect(
      db.query(`update public.compliance_analyses set summary = '{}'::jsonb where id = '${analysisId}'`),
    ).rejects.toThrow(/compliance analysis is immutable/i);

    await become(outsider);
    const hidden = await db.query<{ total: number }>(`
      select count(*)::int as total from public.compliance_analyses where id = '${analysisId}'
    `);
    expect(hidden.rows[0].total).toBe(0);
  });
});
