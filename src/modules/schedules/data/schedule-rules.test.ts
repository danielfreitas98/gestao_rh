import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateScheduleDays, type SchedulePattern } from "@/modules/schedules/domain/cycle";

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
let establishmentId = "";
let otherEstablishmentId = "";
let anaId = "";
let brunoId = "";
let nightScheduleId = "";
let crossScheduleId = "";

async function become(userId: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
}

async function asOwner(userId: string, sql: string) {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  return db.exec(sql);
}

function payload(
  name: string,
  pattern: SchedulePattern,
  periodStart: string,
  periodEnd: string,
) {
  const generated = generateScheduleDays(pattern, periodStart, periodEnd);
  if (!generated.ok) throw new Error(generated.message);
  return {
    name,
    establishment_id: establishmentId,
    period_start: periodStart,
    period_end: periodEnd,
    minimum_rest_minutes: 660,
    pattern: generated.value.pattern,
    pattern_snapshot: generated.value.snapshot,
    shifts: generated.value.shifts.map((shift) => ({
      key: shift.key,
      name: shift.name,
      start_minute: shift.startMinute,
      end_minute: shift.endMinute,
    })),
    days: generated.value.days.map((day) => ({
      work_date: day.workDate,
      day_kind: day.kind,
      shift_key: day.shiftKey,
    })),
  };
}

async function createDraft(name: string, pattern: SchedulePattern, periodStart: string, periodEnd: string) {
  const created = await db.query<{ id: string }>(
    "select public.create_schedule_draft($1::jsonb) as id",
    [JSON.stringify(payload(name, pattern, periodStart, periodEnd))],
  );
  return created.rows[0].id;
}

describe("regras da escala", () => {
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
      insert into auth.users (id, raw_user_meta_data)
      values
        ('${userA}', '{}'::jsonb),
        ('${userB}', '{}'::jsonb),
        ('${analyst}', '{}'::jsonb),
        ('${viewer}', '{}'::jsonb),
        ('${manager}', '{}'::jsonb)
    `);

    await become(userA);
    const org = await db.query<{ id: string }>(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização A', '11222333000181')
      returning id
    `);
    const organizationId = org.rows[0].id;
    const establishment = await db.query<{ id: string }>(`
      insert into public.establishments (organization_id, name, timezone)
      values ('${organizationId}', 'Matriz', 'America/Sao_Paulo')
      returning id
    `);
    establishmentId = establishment.rows[0].id;
    const other = await db.query<{ id: string }>(`
      insert into public.establishments (organization_id, name, timezone)
      values ('${organizationId}', 'Filial', 'America/Sao_Paulo')
      returning id
    `);
    otherEstablishmentId = other.rows[0].id;
    const ana = await db.query<{ id: string }>(`
      insert into public.employees (organization_id, establishment_id, registration, name, hire_date)
      values ('${organizationId}', '${establishmentId}', '100', 'Ana', '2026-01-01')
      returning id
    `);
    anaId = ana.rows[0].id;
    const bruno = await db.query<{ id: string }>(`
      insert into public.employees (organization_id, establishment_id, registration, name, hire_date)
      values ('${organizationId}', '${otherEstablishmentId}', '200', 'Bruno', '2026-01-01')
      returning id
    `);
    brunoId = bruno.rows[0].id;

    await db.exec("reset role");
    await db.exec(`
      insert into public.organization_users (organization_id, user_id, role, status)
      values
        ('${organizationId}', '${analyst}', 'hr_analyst', 'active'),
        ('${organizationId}', '${viewer}', 'viewer', 'active'),
        ('${organizationId}', '${manager}', 'hr_manager', 'active')
    `);

    await become(userB);
    await db.exec(`
      insert into public.organizations (legal_name, cnpj)
      values ('Organização B', '99888777000166')
    `);

    await become(userA);
    nightScheduleId = await createDraft(
      "Noturno com manhã",
      {
        type: "custom_cycle",
        mode: "cycle",
        shifts: [
          { key: "noite", name: "Noite", startMinute: 19 * 60, endMinute: 7 * 60 },
          { key: "manha", name: "Manhã", startMinute: 8 * 60, endMinute: 12 * 60 },
        ],
        steps: [
          { kind: "work", shiftKey: "noite" },
          { kind: "work", shiftKey: "manha" },
        ],
      },
      "2026-06-15",
      "2026-06-16",
    );
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it("mantém o turno das 19h às 07h inteiro no fuso de São Paulo", async () => {
    await become(userA);
    const bounds = await db.query<{ starts_at: string; ends_at: string; hours: string }>(`
      select
        to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as starts_at,
        to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as ends_at,
        extract(epoch from (ends_at - starts_at)) / 3600 as hours
      from public.local_shift_bounds('2026-06-15', ${19 * 60}, ${7 * 60}, 'America/Sao_Paulo')
    `);
    expect(bounds.rows[0]).toMatchObject({
      starts_at: "2026-06-15 22:00",
      ends_at: "2026-06-16 10:00",
    });
    expect(Number(bounds.rows[0].hours)).toBe(12);

    const version = await db.query<{ id: string }>(`
      select id from public.schedule_versions where schedule_id = '${nightScheduleId}'
    `);
    const nightDay = await db.query<{ id: string }>(`
      select id from public.schedule_days
      where schedule_version_id = '${version.rows[0].id}' and work_date = '2026-06-15'
    `);
    await db.exec(`
      insert into public.schedule_assignments (schedule_day_id, employee_id)
      values ('${nightDay.rows[0].id}', '${anaId}')
    `);
    const stored = await db.query<{ starts_at: string; ends_at: string; total: number }>(`
      select
        to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as starts_at,
        to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as ends_at,
        (select count(*) from public.schedule_assignments where schedule_version_id = '${version.rows[0].id}')::int as total
      from public.schedule_assignments
      where schedule_day_id = '${nightDay.rows[0].id}'
    `);
    expect(stored.rows[0].starts_at).toBe("2026-06-15 22:00");
    expect(stored.rows[0].ends_at).toBe("2026-06-16 10:00");
    expect(stored.rows[0].total).toBe(1);
  });

  it("aceita a manhã seguinte sem sobreposição e mede 60 minutos de descanso", async () => {
    await become(userA);
    const version = await db.query<{ id: string }>(`
      select id from public.schedule_versions where schedule_id = '${nightScheduleId}'
    `);
    const morning = await db.query<{ id: string }>(`
      select id from public.schedule_days
      where schedule_version_id = '${version.rows[0].id}' and work_date = '2026-06-16'
    `);
    await db.exec(`
      insert into public.schedule_assignments (schedule_day_id, employee_id)
      values ('${morning.rows[0].id}', '${anaId}')
    `);
    const rest = await db.query<{ minutes: number }>(`
      select public.rest_minutes(
        (select ends_at from public.schedule_assignments a join public.schedule_days d on d.id = a.schedule_day_id where d.work_date = '2026-06-15'),
        (select starts_at from public.schedule_assignments a join public.schedule_days d on d.id = a.schedule_day_id where d.work_date = '2026-06-16')
      ) as minutes
    `);
    expect(rest.rows[0].minutes).toBe(60);
  });

  it("impede dois turnos sobrepostos da mesma pessoa, inclusive entre escalas", async () => {
    await become(userA);
    const overlappingId = await createDraft(
      "Manhã que invade o noturno",
      {
        type: "custom_cycle",
        mode: "cycle",
        shifts: [{ key: "cedo", name: "Cedo", startMinute: 6 * 60, endMinute: 10 * 60 }],
        steps: [{ kind: "work", shiftKey: "cedo" }],
      },
      "2026-06-16",
      "2026-06-16",
    );
    const day = await db.query<{ id: string }>(`
      select days.id
      from public.schedule_days as days
      join public.schedule_versions as versions on versions.id = days.schedule_version_id
      where versions.schedule_id = '${overlappingId}'
    `);
    await expect(
      db.exec(`
        insert into public.schedule_assignments (schedule_day_id, employee_id)
        values ('${day.rows[0].id}', '${anaId}')
      `),
    ).rejects.toThrow(/overlapping shift/i);

    await expect(
      db.exec(`
        insert into public.schedule_assignments (schedule_day_id, employee_id)
        values ('${day.rows[0].id}', '${brunoId}')
      `),
    ).rejects.toThrow(/employee is outside the establishment/i);
  });

  it("deixa o analista no rascunho e só o gestor publica", async () => {
    await become(userA);
    crossScheduleId = await createDraft(
      "Administrativo",
      {
        type: "weekly_5x2",
        shift: { key: "turno", name: "Administrativo", startMinute: 8 * 60, endMinute: 17 * 60 },
      },
      "2026-06-01",
      "2026-06-05",
    );
    const version = await db.query<{ id: string }>(`
      select id from public.schedule_versions where schedule_id = '${crossScheduleId}'
    `);
    const versionId = version.rows[0].id;

    await become(analyst);
    await expect(
      db.exec(`
        update public.schedule_versions
        set status = 'published', published_at = now(), published_by = '${analyst}'
        where id = '${versionId}'
      `),
    ).rejects.toThrow(/schedule publish is restricted/i);
    const stillDraft = await db.query<{ status: string }>(`
      select status from public.schedule_versions where id = '${versionId}'
    `);
    expect(stillDraft.rows[0].status).toBe("draft");

    await become(manager);
    await db.exec(`
      update public.schedule_versions
      set status = 'published', published_at = now(), published_by = '${manager}'
      where id = '${versionId}'
    `);
    const published = await db.query<{ status: string }>(`
      select status from public.schedule_versions where id = '${versionId}'
    `);
    expect(published.rows[0].status).toBe("published");
  });

  it("recusa alteração da versão publicada e permite a revisão sem colidir com ela", async () => {
    await become(manager);
    const version = await db.query<{ id: string }>(`
      select id from public.schedule_versions where schedule_id = '${crossScheduleId}' and status = 'published'
    `);
    const day = await db.query<{ id: string }>(`
      select id from public.schedule_days where schedule_version_id = '${version.rows[0].id}' and day_kind = 'work' limit 1
    `);
    await asOwner(
      manager,
      `update public.schedule_days set day_kind = 'off', shift_definition_id = null where id = '${day.rows[0].id}'`,
    ).then(
      () => {
        throw new Error("a versão publicada foi alterada");
      },
      (error: unknown) => {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toMatch(/published schedule version is immutable/i);
      },
    );

    await become(analyst);
    const copied = await db.query<{ id: string }>(
      "select public.copy_schedule_version($1) as id",
      [version.rows[0].id],
    );
    expect(copied.rows[0].id).toBe(crossScheduleId);
    const drafts = await db.query<{ total: number }>(`
      select count(*)::int as total
      from public.schedule_versions
      where schedule_id = '${crossScheduleId}' and status = 'draft'
    `);
    expect(drafts.rows[0].total).toBe(1);
  });

  it("copia as alocações da versão publicada sem colidir com ela mesma", async () => {
    await become(manager);
    const version = await db.query<{ id: string }>(`
      select id from public.schedule_versions
      where schedule_id = '${nightScheduleId}' and status = 'draft'
    `);
    await db.exec(`
      update public.schedule_versions
      set status = 'published', published_at = now(), published_by = '${manager}'
      where id = '${version.rows[0].id}'
    `);

    await become(analyst);
    await db.query("select public.copy_schedule_version($1)", [version.rows[0].id]);
    const copied = await db.query<{ total: number }>(`
      select count(*)::int as total
      from public.schedule_assignments as assignments
      join public.schedule_versions as versions on versions.id = assignments.schedule_version_id
      where versions.schedule_id = '${nightScheduleId}' and versions.status = 'draft'
    `);
    expect(copied.rows[0].total).toBe(2);
  });

  it("esconde a escala de outra organização e o visualizador não grava", async () => {
    await become(viewer);
    const visible = await db.query<{ name: string }>("select name from public.schedules order by name");
    expect(visible.rows.map((row) => row.name)).toContain("Administrativo");
    await expect(
      db.exec(`
        insert into public.schedules (organization_id, establishment_id, name, pattern)
        select organization_id, establishment_id, 'Intrusa', 'fixed_shift'
        from public.schedules
        limit 1
      `),
    ).rejects.toThrow(/row-level security/i);

    await become(userB);
    const foreign = await db.query("select id from public.schedules");
    expect(foreign.rows).toHaveLength(0);
  });

  it("grava a proposta automática com a pessoa já alocada", async () => {
    const body = {
      ...payload(
        "Escala automática",
        {
          type: "weekly_5x2",
          shift: { key: "jornada", name: "Jornada 5x2", startMinute: 8 * 60, endMinute: 17 * 60, breakMinutes: 60 },
        },
        "2026-07-06",
        "2026-07-10",
      ),
      assignments: [{ employee_id: anaId, work_date: "2026-07-06" }],
    };

    await become(viewer);
    await expect(db.query("select public.create_proposed_schedule($1::jsonb)", [JSON.stringify(body)])).rejects.toThrow(
      /schedule draft is restricted/i,
    );

    await become(analyst);
    const created = await db.query<{ id: string }>("select public.create_proposed_schedule($1::jsonb) as id", [
      JSON.stringify(body),
    ]);
    const assigned = await db.query<{ total: number; name: string }>(`
      select count(*)::int as total, min(employees.name) as name
      from public.schedule_assignments as assignments
      join public.schedule_versions as versions on versions.id = assignments.schedule_version_id
      join public.employees on employees.id = assignments.employee_id
      where versions.schedule_id = '${created.rows[0].id}'
    `);
    expect(assigned.rows[0]).toEqual({ total: 1, name: "Ana" });
  });
});
