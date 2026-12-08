import { Temporal } from "temporal-polyfill";
import { analyze, type AdoptedRule, type AnalysisAssignment, type OccurrenceDraft } from "@/modules/compliance/domain/engine";
import { distributeBreak, presenceByLocalDate } from "@/modules/compliance/domain/intervals";
import { parseMeterParameters } from "@/modules/compliance/domain/parameters";
import { addIsoDays, shiftDurationMinutes, weekdayIndex } from "@/modules/schedules/domain/time";

export type BaselineAssignment = {
  employeeId: string;
  employeeName: string;
  shiftKey: string;
  workDate: string;
  startsAt: string;
  endsAt: string;
  breakMinutes: number | null;
};

export type WorkSlot = { shiftKey: string; workDate: string };

export type ShiftEdit = {
  key: string;
  name: string;
  startMinute: number;
  endMinute: number;
  breakMinutes: number | null;
  headcount: number;
};

export type HireEdit = { name: string; shiftKey: string };

export type SimulationInput = {
  timeZone: string;
  periodStart: string;
  periodEnd: string;
  establishmentId: string;
  baseline: BaselineAssignment[];
  slots: WorkSlot[];
  edits: ShiftEdit[];
  hires: HireEdit[];
  adoptions: AdoptedRule[];
  holidays: { date: string; establishmentId: string | null }[];
  contracts: { employeeId: string; weeklyMinutes: number; validFrom: string; validTo: string | null }[];
  hourlyCents: number;
  overtimePercent: number;
};

export type CoverageGap = {
  date: string;
  shiftKey: string;
  shiftName: string;
  assigned: number;
  required: number;
};

export type CostReading = {
  workMinutes: number | null;
  overtimeMinutes: number | null;
  estimatedCostCents: number | null;
  note: string | null;
};

export type SimulationSummary = {
  status: "completed" | "failed";
  error: string | null;
  coverage: { slots: number; covered: number; gaps: CoverageGap[] };
  baselineCoverage: { slots: number; covered: number };
  simulated: CostReading;
  baseline: CostReading;
  addedCount: number;
  removedCount: number;
  simulatedPeople: number;
  baselinePeople: number;
};

export type SimulationOutcome =
  | {
      ok: true;
      summary: SimulationSummary;
      added: OccurrenceDraft[];
      removed: OccurrenceDraft[];
    }
  | { ok: false; message: string };

export function localShiftBounds(workDate: string, startMinute: number, endMinute: number, timeZone: string) {
  const [year, month, day] = workDate.split("-").map(Number);
  const start = Temporal.ZonedDateTime.from({
    timeZone,
    year,
    month,
    day,
    hour: Math.floor(startMinute / 60),
    minute: startMinute % 60,
    second: 0,
  });
  let end = Temporal.ZonedDateTime.from({
    timeZone,
    year,
    month,
    day,
    hour: Math.floor(endMinute / 60),
    minute: endMinute % 60,
    second: 0,
  });
  if (Temporal.ZonedDateTime.compare(end, start) <= 0) end = end.add({ days: 1 });
  return { startsAt: start.toInstant().toString(), endsAt: end.toInstant().toString() };
}

export function estimateCostCents(workMinutes: number, overtimeMinutes: number, hourlyCents: number, overtimePercent: number) {
  const regular = Math.max(workMinutes - overtimeMinutes, 0);
  const normal = Math.round((regular * hourlyCents) / 60);
  const extra = Math.round((overtimeMinutes * hourlyCents * (100 + overtimePercent)) / 100 / 60);
  return normal + extra;
}

export function simulate(input: SimulationInput): SimulationOutcome {
  const known = new Map(input.edits.map((edit) => [edit.key, edit]));
  for (const edit of input.edits) {
    if (!Number.isInteger(edit.startMinute) || !Number.isInteger(edit.endMinute)) {
      return { ok: false, message: "O horário do turno é inválido." };
    }
    if (edit.startMinute < 0 || edit.startMinute > 1439 || edit.endMinute < 0 || edit.endMinute > 1439 || edit.startMinute === edit.endMinute) {
      return { ok: false, message: "O horário do turno é inválido." };
    }
    const duration = shiftDurationMinutes(edit.startMinute, edit.endMinute);
    if (edit.breakMinutes != null && (!Number.isInteger(edit.breakMinutes) || edit.breakMinutes < 0 || edit.breakMinutes >= duration)) {
      return { ok: false, message: "O intervalo precisa ser menor que a jornada." };
    }
    if (!Number.isInteger(edit.headcount) || edit.headcount < 0 || edit.headcount > 30) {
      return { ok: false, message: "A quantidade de pessoas precisa ficar entre 0 e 30." };
    }
  }
  for (const hire of input.hires) {
    if (!known.has(hire.shiftKey) || hire.name.trim().length < 2 || hire.name.trim().length > 80) {
      return { ok: false, message: "Informe o nome da contratação e o turno." };
    }
  }
  if (!Number.isInteger(input.hourlyCents) || input.hourlyCents < 0 || input.hourlyCents > 100_000_000) {
    return { ok: false, message: "Informe o valor da hora usado na estimativa." };
  }
  if (!Number.isInteger(input.overtimePercent) || input.overtimePercent < 0 || input.overtimePercent > 300) {
    return { ok: false, message: "O percentual da hora extra precisa ficar entre 0 e 300." };
  }

  const simulated = buildSimulated(input);
  const baselineAssignments = input.baseline.map((item) => ({
    employeeId: item.employeeId,
    employeeName: item.employeeName,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    breakMinutes: item.breakMinutes,
  }));
  const legal = {
    timeZone: input.timeZone,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    establishmentId: input.establishmentId,
    adoptions: input.adoptions,
    holidays: input.holidays,
    contracts: input.contracts,
  };
  const baselineAnalysis = analyze({ ...legal, assignments: baselineAssignments });
  const simulatedAnalysis = analyze({ ...legal, assignments: simulated });
  const coverage = cover(input, true);
  const baselineCoverage = cover(input, false);
  const simulatedCost = price(simulated, input);
  const baselineCost = price(baselineAssignments, input);

  if (!baselineAnalysis.ok) {
    return failedSimulation(baselineAnalysis.message, coverage, baselineCoverage, simulatedCost, baselineCost, simulated, baselineAssignments);
  }
  if (!simulatedAnalysis.ok) {
    return failedSimulation(simulatedAnalysis.message, coverage, baselineCoverage, simulatedCost, baselineCost, simulated, baselineAssignments);
  }

  const added = simulatedAnalysis.occurrences.filter((item) => !baselineAnalysis.occurrences.some((current) => sameOccurrence(current, item)));
  const removed = baselineAnalysis.occurrences.filter((item) => !simulatedAnalysis.occurrences.some((current) => sameOccurrence(current, item)));

  return {
    ok: true,
    summary: {
      status: "completed",
      error: null,
      coverage,
      baselineCoverage: { slots: baselineCoverage.slots, covered: baselineCoverage.covered },
      simulated: simulatedCost,
      baseline: baselineCost,
      addedCount: added.length,
      removedCount: removed.length,
      simulatedPeople: distinct(simulated),
      baselinePeople: distinct(baselineAssignments),
    },
    added: added.slice(0, 200),
    removed: removed.slice(0, 200),
  };
}

function failedSimulation(
  message: string,
  coverage: SimulationSummary["coverage"],
  baselineCoverage: SimulationSummary["baselineCoverage"],
  simulatedCost: CostReading,
  baselineCost: CostReading,
  simulated: AnalysisAssignment[],
  baselineAssignments: AnalysisAssignment[],
): SimulationOutcome {
  return {
    ok: true,
    summary: {
      status: "failed",
      error: message,
      coverage,
      baselineCoverage: { slots: baselineCoverage.slots, covered: baselineCoverage.covered },
      simulated: emptyCost(simulatedCost.note),
      baseline: emptyCost(baselineCost.note),
      addedCount: 0,
      removedCount: 0,
      simulatedPeople: distinct(simulated),
      baselinePeople: distinct(baselineAssignments),
    },
    added: [],
    removed: [],
  };
}

function emptyCost(note: string | null): CostReading {
  return { workMinutes: null, overtimeMinutes: null, estimatedCostCents: null, note };
}

function sameOccurrence(left: OccurrenceDraft, right: OccurrenceDraft) {
  return left.employeeId === right.employeeId && left.workDate === right.workDate && left.class === right.class && left.code === right.code;
}

function distinct(assignments: { employeeId: string }[]) {
  return new Set(assignments.map((item) => item.employeeId)).size;
}

function buildSimulated(input: SimulationInput): AnalysisAssignment[] {
  const assignments: AnalysisAssignment[] = [];
  for (const edit of input.edits) {
    const dates = [...new Set(input.slots.filter((slot) => slot.shiftKey === edit.key).map((slot) => slot.workDate))].sort();
    const named = input.hires.filter((hire) => hire.shiftKey === edit.key);
    const target = Math.max(edit.headcount, named.length);
    const pool = [
      ...named.map((hire, index) => ({ id: `sim:${edit.key}:${index}`, name: hire.name.trim() })),
      ...Array.from({ length: Math.max(target - named.length, 0) }, (_, index) => ({
        id: `sim:${edit.key}:extra:${index}`,
        name: `Pessoa simulada ${index + 1}`,
      })),
    ];
    for (const date of dates) {
      const existing = input.baseline
        .filter((item) => item.shiftKey === edit.key && item.workDate === date)
        .map((item) => ({ id: item.employeeId, name: item.employeeName }))
        .filter((person, index, list) => list.findIndex((item) => item.id === person.id) === index)
        .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
      const kept = existing.slice(0, Math.max(target - named.length, 0));
      const added = pool.slice(0, target - kept.length);
      for (const person of [...kept, ...added]) {
        const bounds = localShiftBounds(date, edit.startMinute, edit.endMinute, input.timeZone);
        assignments.push({
          employeeId: person.id,
          employeeName: person.name,
          startsAt: bounds.startsAt,
          endsAt: bounds.endsAt,
          breakMinutes: edit.breakMinutes,
        });
      }
    }
  }
  return assignments;
}

function cover(input: SimulationInput, simulated: boolean) {
  const gaps: CoverageGap[] = [];
  let slots = 0;
  let covered = 0;
  for (const edit of input.edits) {
    const dates = [...new Set(input.slots.filter((slot) => slot.shiftKey === edit.key).map((slot) => slot.workDate))];
    for (const date of dates) {
      slots += 1;
      const assigned = simulated
        ? new Set(
            buildSimulated({ ...input, edits: [edit], hires: input.hires.filter((hire) => hire.shiftKey === edit.key) })
              .filter((item) => presenceDate(item.startsAt, input.timeZone) === date)
              .map((item) => item.employeeId),
          ).size
        : new Set(input.baseline.filter((item) => item.shiftKey === edit.key && item.workDate === date).map((item) => item.employeeId)).size;
      if (assigned >= edit.headcount) covered += 1;
      else gaps.push({ date, shiftKey: edit.key, shiftName: edit.name, assigned, required: edit.headcount });
    }
  }
  return { slots, covered, gaps: gaps.slice(0, 20) };
}

function presenceDate(startsAt: string, timeZone: string) {
  return Temporal.Instant.from(startsAt).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

function price(assignments: AnalysisAssignment[], input: SimulationInput): CostReading {
  const measured = measureWeeks(assignments, input);
  if (measured.unmeasured) {
    return {
      workMinutes: null,
      overtimeMinutes: null,
      estimatedCostCents: null,
      note: "Intervalo não informado. A hora extra e o custo não foram estimados.",
    };
  }
  const overtime = measured.overtimeMinutes;
  const work = measured.workMinutes;
  return {
    workMinutes: work,
    overtimeMinutes: overtime,
    estimatedCostCents: estimateCostCents(work, overtime ?? 0, input.hourlyCents, input.overtimePercent),
    note: measured.note,
  };
}

function measureWeeks(assignments: AnalysisAssignment[], input: SimulationInput) {
  const weeks = new Map<string, Map<string, number>>();
  let unmeasured = false;
  for (const item of assignments) {
    const slices = workedSlices(item, input.timeZone);
    if (slices == null) {
      unmeasured = true;
      continue;
    }
    for (const slice of slices) {
      if (slice.date < input.periodStart || slice.date > input.periodEnd) continue;
      const ceiling = weeklyCeiling(slice.date, input.adoptions);
      const start = ceiling === "conflict" || ceiling == null ? weekStart(slice.date, 0) : weekStart(slice.date, ceiling.weekStartWeekday);
      const person = weeks.get(item.employeeId) ?? new Map<string, number>();
      const current = person.get(start) ?? 0;
      person.set(start, current + slice.work);
      weeks.set(item.employeeId, person);
    }
  }
  if (unmeasured) return { unmeasured: true, workMinutes: 0, overtimeMinutes: null as number | null, note: null };
  let workMinutes = 0;
  let overtimeMinutes = 0;
  let priced = false;
  let missingCeiling = false;
  for (const [employeeId, person] of weeks) {
    for (const [start, minutes] of person) {
      workMinutes += minutes;
      const anchor = start < input.periodStart ? input.periodStart : start;
      const ceiling = weeklyCeiling(anchor, input.adoptions);
      const contract = input.contracts.find(
        (item) => item.employeeId === employeeId && item.validFrom <= anchor && (item.validTo == null || item.validTo >= anchor),
      );
      const limit = ceiling === "conflict" ? null : ceiling?.maxMinutes ?? contract?.weeklyMinutes ?? null;
      if (limit == null) {
        missingCeiling = true;
        continue;
      }
      priced = true;
      overtimeMinutes += Math.max(minutes - limit, 0);
    }
  }
  const note = missingCeiling
    ? priced
      ? "Parte da semana não tem teto adotado nem contrato. Esse trecho ficou na hora normal."
      : "Não há teto semanal adotado nem contrato. Nenhuma hora foi classificada como extra."
    : null;
  return { unmeasured: false, workMinutes, overtimeMinutes: missingCeiling && !priced ? null : overtimeMinutes, note };
}

function workedSlices(item: AnalysisAssignment, timeZone: string) {
  const presence = presenceByLocalDate(item.startsAt, item.endsAt, timeZone);
  const total = presence.reduce((sum, part) => sum + part.minutes, 0);
  if (item.breakMinutes == null || item.breakMinutes >= total) return null;
  return distributeBreak(presence, item.breakMinutes);
}

function weekStart(date: string, weekday: number) {
  return addIsoDays(date, -((weekdayIndex(date) - weekday + 7) % 7));
}

function weeklyCeiling(date: string, adoptions: AdoptedRule[]): { maxMinutes: number; weekStartWeekday: number } | "conflict" | null {
  const matching = adoptions.filter((rule) => rule.code === "weekly_work_minutes" && date >= rule.validFrom && (rule.validTo == null || date <= rule.validTo));
  if (matching.length === 0) return null;
  const top = Math.max(...matching.map((rule) => rule.priority));
  const chosen = matching.filter((rule) => rule.priority === top);
  if (chosen.length !== 1) return "conflict" as const;
  const rule = chosen[0];
  const raw = rule.overrides && typeof rule.overrides === "object" && !Array.isArray(rule.overrides) && Object.keys(rule.overrides).length > 0
    ? rule.overrides
    : rule.parameters;
  const parsed = parseMeterParameters("weekly_work_minutes", raw, rule.name);
  if (!parsed.ok) return "conflict" as const;
  const parameters = parsed.parameters as { maxMinutes?: unknown; weekStartWeekday?: unknown };
  if (typeof parameters.maxMinutes !== "number" || typeof parameters.weekStartWeekday !== "number") return "conflict";
  return { maxMinutes: parameters.maxMinutes, weekStartWeekday: parameters.weekStartWeekday };
}
