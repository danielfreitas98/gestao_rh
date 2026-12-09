import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { isComplianceSchemaMissing, readAnalysisInput } from "@/modules/compliance/data/compliance";
import { withStatute } from "@/modules/compliance/domain/statute";
import type { SimulationShift } from "@/modules/simulations/domain/input";
import type { BaselineAssignment, HireEdit, ShiftEdit, WorkSlot } from "@/modules/simulations/domain/simulate";

type Client = Awaited<ReturnType<typeof createClient>>;
type Embedded<T> = T | T[] | null;

function one<T>(value: Embedded<T>) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export async function listScheduleChoices(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("schedule_versions")
    .select("id, version_number, status, period_start, schedules!inner(name, organization_id)")
    .eq("schedules.organization_id", organizationId)
    .order("period_start", { ascending: false })
    .limit(40);
  if (listed.error) return { missing: isComplianceSchemaMissing(listed.error), failed: !isComplianceSchemaMissing(listed.error), versions: [] };
  return {
    missing: false,
    failed: false,
    versions: (listed.data ?? []).map((row) => {
      const schedule = one(row.schedules as Embedded<{ name: string }>);
      const status = row.status === "published" ? "publicada" : "rascunho";
      return {
        id: row.id as string,
        label: `${schedule?.name ?? "Escala"} · versão ${row.version_number} ${status}`,
      };
    }),
  };
}

export async function loadSimulationSource(supabase: Client, organizationId: string, versionId: string) {
  const legal = await readAnalysisInput(supabase, organizationId, versionId);
  const schemaError = legal.error && "code" in legal.error ? legal.error : null;
  if (legal.error || !legal.input) {
    const missing = isComplianceSchemaMissing(schemaError);
    return { missing, failed: !missing, source: null };
  }

  const [shifts, days, assignments] = await Promise.all([
    supabase.from("shift_definitions").select("shift_key, name, start_minute, end_minute, break_minutes").eq("schedule_version_id", versionId),
    supabase.from("schedule_days").select("work_date, day_kind, shift_definitions(shift_key)").eq("schedule_version_id", versionId),
    supabase
      .from("schedule_assignments")
      .select("employee_id, starts_at, ends_at, employees(name), schedule_days(work_date, shift_definitions(shift_key, break_minutes))")
      .eq("schedule_version_id", versionId),
  ]);
  const error = shifts.error ?? days.error ?? assignments.error;
  if (error) return { missing: isComplianceSchemaMissing(error), failed: true, source: null };

  const baseline: BaselineAssignment[] = [];
  const peopleByShift = new Map<string, Map<string, Set<string>>>();
  for (const row of assignments.data ?? []) {
    const employee = one(row.employees as Embedded<{ name: string }>);
    const day = one(row.schedule_days as Embedded<{ work_date: string; shift_definitions: Embedded<{ shift_key: string; break_minutes: number | null }> }>);
    const shift = day ? one(day.shift_definitions) : null;
    if (!day || !shift) continue;
    const workDate = String(day.work_date).slice(0, 10);
    baseline.push({
      employeeId: row.employee_id as string,
      employeeName: employee?.name ?? "Funcionário",
      shiftKey: shift.shift_key,
      workDate,
      startsAt: row.starts_at as string,
      endsAt: row.ends_at as string,
      breakMinutes: shift.break_minutes,
    });
    const dates = peopleByShift.get(shift.shift_key) ?? new Map<string, Set<string>>();
    const names = dates.get(workDate) ?? new Set<string>();
    names.add(employee?.name ?? "Funcionário");
    dates.set(workDate, names);
    peopleByShift.set(shift.shift_key, dates);
  }

  const slots: WorkSlot[] = [];
  for (const row of days.data ?? []) {
    if (row.day_kind !== "work") continue;
    const shift = one(row.shift_definitions as Embedded<{ shift_key: string }>);
    if (!shift) continue;
    slots.push({ shiftKey: shift.shift_key, workDate: String(row.work_date).slice(0, 10) });
  }

  const shiftRows: SimulationShift[] = (shifts.data ?? []).map((row) => {
    const dates = peopleByShift.get(row.shift_key as string) ?? new Map<string, Set<string>>();
    const busiest = Math.max(0, ...[...dates.values()].map((names) => names.size));
    const people = [...new Set([...dates.values()].flatMap((names) => [...names]))].sort((left, right) => left.localeCompare(right, "pt-BR"));
    return {
      key: row.shift_key as string,
      name: row.name as string,
      startMinute: row.start_minute as number,
      endMinute: row.end_minute as number,
      breakMinutes: (row.break_minutes as number | null) ?? null,
      headcount: busiest,
      people,
    };
  });

  return {
    missing: false,
    failed: false,
    source: {
      versionId,
      periodStart: legal.input.periodStart,
      periodEnd: legal.input.periodEnd,
      timeZone: legal.input.timeZone,
      establishmentId: legal.input.establishmentId,
      baseline,
      slots,
      shifts: shiftRows,
      adoptions: withStatute(legal.input).adoptions,
      holidays: withStatute(legal.input).holidays,
      contracts: legal.input.contracts,
    },
  };
}

export async function listScenarios(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("simulation_scenarios")
    .select("id, name, created_at, schedule_versions(version_number, schedules(name)), simulation_results(summary)")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (listed.error) {
    const missing = listed.error.code === "42P01" || listed.error.code === "PGRST205" || listed.error.code === "PGRST202";
    return { missing, failed: !missing, scenarios: [] };
  }
  return {
    missing: false,
    failed: false,
    scenarios: (listed.data ?? []).map((row) => {
        const version = one(row.schedule_versions as Embedded<{ version_number: number; schedules: Embedded<{ name: string }> }>);
        const schedule = version ? one(version.schedules) : null;
        const result = one(row.simulation_results as Embedded<{ summary: { coverage?: { covered?: number; slots?: number }; simulated?: { estimatedCostCents?: number | null } } }>);
        return {
          id: row.id as string,
          name: row.name as string,
          scheduleName: schedule?.name ?? "Escala",
          versionNumber: version?.version_number ?? null,
          createdAt: row.created_at as string,
          covered: result?.summary.coverage?.covered ?? null,
          slots: result?.summary.coverage?.slots ?? null,
          costCents: result?.summary.simulated?.estimatedCostCents ?? null,
    };
  }),
  };
}

export async function loadScenario(supabase: Client, organizationId: string, scenarioId: string) {
  const scenario = await supabase
    .from("simulation_scenarios")
    .select("id, name, created_at, assumptions, schedule_versions(version_number, status, schedules(name))")
    .eq("id", scenarioId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (scenario.error) return { missing: scenario.error.code === "42P01" || scenario.error.code === "PGRST205", failed: true, scenario: null };
  if (!scenario.data) return { missing: false, failed: false, scenario: null };
  const result = await supabase
    .from("simulation_results")
    .select("summary, occurrences")
    .eq("scenario_id", scenarioId)
    .maybeSingle();
  if (result.error || !result.data) return { missing: false, failed: true, scenario: null };
  const version = one(scenario.data.schedule_versions as Embedded<{ version_number: number; status: string; schedules: Embedded<{ name: string }> }>);
  const schedule = version ? one(version.schedules) : null;
  return {
    missing: false,
    failed: false,
    scenario: {
      id: scenario.data.id as string,
      name: scenario.data.name as string,
      createdAt: scenario.data.created_at as string,
      scheduleName: schedule?.name ?? "Escala",
      versionNumber: version?.version_number ?? null,
      versionStatus: version?.status ?? "draft",
      assumptions: scenario.data.assumptions as { shifts?: ShiftEdit[]; hires?: HireEdit[] },
      summary: result.data.summary as SimulationSummaryRow,
      occurrences: result.data.occurrences as { added?: OccurrenceRow[]; removed?: OccurrenceRow[] },
    },
  };
}

type SimulationSummaryRow = {
  status?: string;
  error?: string | null;
  coverage?: { slots?: number; covered?: number; gaps?: { date: string; shiftName: string; assigned: number; required: number }[] };
  baselineCoverage?: { slots?: number; covered?: number };
  simulated?: { workMinutes?: number | null; overtimeMinutes?: number | null; estimatedCostCents?: number | null; note?: string | null };
  baseline?: { workMinutes?: number | null; overtimeMinutes?: number | null; estimatedCostCents?: number | null; note?: string | null };
  addedCount?: number;
  removedCount?: number;
  simulatedPeople?: number;
  baselinePeople?: number;
};

type OccurrenceRow = {
  employeeName?: string | null;
  workDate?: string | null;
  class?: string;
  severity?: string;
  code?: string;
  message?: string;
  measured?: Record<string, number | string | null>;
};

