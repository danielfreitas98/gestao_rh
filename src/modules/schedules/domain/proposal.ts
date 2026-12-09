import type { AdoptedRule } from "@/modules/compliance/domain/engine";
import { meterLabels, parseMeterParameters, type LegalMeterCode, type MeterParameters } from "@/modules/compliance/domain/parameters";
import { generateScheduleDays, type GeneratedSchedule, type SchedulePattern } from "@/modules/schedules/domain/cycle";
import { addIsoDays, eachIsoDate, weekdayIndex } from "@/modules/schedules/domain/time";

export type ProposalWindow = {
  weekday: number;
  startMinute: number;
  endMinute: number;
  validFrom: string;
  validTo: string | null;
};

export type ProposalAbsence = {
  startsOn: string;
  endsOn: string;
};

export type ProposalEmployee = {
  id: string;
  name: string;
  status: "active" | "leave" | "terminated";
  establishmentId: string | null;
  contract: {
    dailyMinutes: number;
    weeklyMinutes: number;
    validFrom: string;
    validTo: string | null;
  } | null;
  windows: ProposalWindow[];
  absences: ProposalAbsence[];
};

export type CoverageGap = { date: string; onDuty: number; required: number };

export type ProposalNotice = {
  excluded: { name: string; reason: string }[];
  salaryNote: boolean;
  coverageGaps: CoverageGap[];
  shiftNote: string | null;
  sundayNote: boolean;
};

export type ProposedSchedule = {
  minimumRestMinutes: number;
  pattern: SchedulePattern;
  generated: GeneratedSchedule;
  assignments: { employeeId: string; workDate: string }[];
  notice: ProposalNotice;
};

export type ProposalInput = {
  establishmentId: string;
  periodStart: string;
  periodEnd: string;
  startMinute: number;
  adoptions: AdoptedRule[];
  employees: ProposalEmployee[];
  coverage?: "weekdays" | "all_days";
  minimumOnDuty?: number;
};

const missingMessage = "Não há regra vigente de jornada, intervalo ou descanso em todo o período.";
const phaseMessage =
  "O período cruza a mudança de 16/12/2026 ou de 16/12/2027. Gere uma escala até a véspera e outra a partir do novo teto.";

export function readProposalNotice(snapshot: unknown): ProposalNotice | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const proposal = (snapshot as { proposal?: unknown }).proposal;
  if (!proposal || typeof proposal !== "object") return null;
  const record = proposal as {
    excluded?: unknown;
    salaryNote?: unknown;
    coverageGaps?: unknown;
    shiftNote?: unknown;
    sundayNote?: unknown;
  };
  if (!Array.isArray(record.excluded) || typeof record.salaryNote !== "boolean") return null;
  const excluded = record.excluded.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { name?: unknown; reason?: unknown };
    if (typeof row.name !== "string" || typeof row.reason !== "string") return [];
    return [{ name: row.name, reason: row.reason }];
  });
  const coverageGaps = Array.isArray(record.coverageGaps)
    ? record.coverageGaps.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { date?: unknown; onDuty?: unknown; required?: unknown };
        if (typeof row.date !== "string" || typeof row.onDuty !== "number" || typeof row.required !== "number") return [];
        return [{ date: row.date, onDuty: row.onDuty, required: row.required }];
      })
    : [];
  return {
    excluded,
    salaryNote: record.salaryNote,
    coverageGaps,
    shiftNote: typeof record.shiftNote === "string" ? record.shiftNote : null,
    sundayNote: record.sundayNote === true,
  };
}

export function proposeAutomaticSchedule(input: ProposalInput): { ok: true; value: ProposedSchedule } | { ok: false; message: string } {
  if (!Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute > 1439) {
    return { ok: false, message: "Informe o horário de entrada." };
  }
  const minimumOnDuty = input.minimumOnDuty ?? 1;
  if (!Number.isInteger(minimumOnDuty) || minimumOnDuty < 1 || minimumOnDuty > 500) {
    return { ok: false, message: "Informe quantas pessoas precisam estar escaladas em cada dia de funcionamento." };
  }
  const coverage = input.coverage ?? "weekdays";

  const dates = eachIsoDate(input.periodStart, input.periodEnd);
  if (dates.length === 0 || dates.length > 366) {
    return { ok: false, message: "O período da escala precisa ter entre 1 e 366 dias." };
  }

  const limits = limitsFor(input.adoptions, dates);
  if (!limits.ok) return limits;
  const daysPerWeek = limits.restDays >= 2 ? 5 : 6;

  const ordered = [...input.employees].sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  const excluded: { name: string; reason: string }[] = [];
  const pool: ProposalEmployee[] = [];
  for (const employee of ordered) {
    if (employee.establishmentId !== input.establishmentId) {
      if (employee.establishmentId == null) excluded.push({ name: employee.name, reason: "Sem estabelecimento." });
      continue;
    }
    if (employee.status === "leave") {
      excluded.push({ name: employee.name, reason: "Afastado." });
      continue;
    }
    if (employee.status !== "active") {
      excluded.push({ name: employee.name, reason: "Desligado." });
      continue;
    }
    if (!employee.contract || employee.contract.dailyMinutes < 60 || employee.contract.weeklyMinutes < 60) {
      excluded.push({ name: employee.name, reason: employee.contract ? "Contrato abaixo de 1 hora." : "Sem contrato vigente." });
      continue;
    }
    pool.push(employee);
  }

  const sizers = pool.filter((employee) => contractCovers(employee, input.periodStart, input.periodEnd));
  const basis = sizers.length > 0 ? sizers : pool.filter((employee) => dates.some((date) => contractCoversDay(employee, date)));
  if (basis.length === 0) {
    const detail = excluded
      .slice(0, 8)
      .map((item) => `${item.name}: ${item.reason}`)
      .join(" ");
    return {
      ok: false,
      message: detail
        ? `Nenhum funcionário ativo deste estabelecimento pode entrar na escala automática. ${detail}`
        : "Nenhum funcionário ativo deste estabelecimento pode entrar na escala automática.",
    };
  }

  const dailyCap = Math.min(limits.ordinary, ...basis.map((employee) => employee.contract?.dailyMinutes ?? limits.ordinary));
  const weeklyCap = Math.min(limits.weeklyMax, ...basis.map((employee) => employee.contract?.weeklyMinutes ?? limits.weeklyMax));
  const workMinutes = Math.min(dailyCap, Math.floor(weeklyCap / daysPerWeek));
  if (workMinutes < 60) return { ok: false, message: "O menor contrato do estabelecimento não chega a 1 hora dentro do teto legal." };

  const breakMinutes = limits.breakFor(workMinutes);
  const presence = workMinutes + breakMinutes;
  if (presence <= 0 || presence >= 1440) return { ok: false, message: "O turno proposto não cabe em um dia." };
  if (1440 - presence < limits.minimumRestMinutes) {
    return { ok: false, message: "O turno não deixa as 11 horas de descanso até a próxima entrada." };
  }
  const endMinute = (input.startMinute + presence) % 1440;
  const shift = {
    key: "jornada",
    name: coverage === "all_days" ? "Jornada com revezamento" : daysPerWeek === 5 ? "Jornada 5x2" : "Jornada 6x1",
    startMinute: input.startMinute,
    endMinute,
    breakMinutes,
  };
  const pattern: SchedulePattern =
    coverage === "all_days"
      ? { type: "fixed_shift", shift, weekdays: [0, 1, 2, 3, 4, 5, 6], dsrWeekday: null }
      : daysPerWeek === 5
        ? { type: "weekly_5x2", shift }
        : { type: "fixed_shift", shift, weekdays: [1, 2, 3, 4, 5, 6], dsrWeekday: 0 };

  const generated = generateScheduleDays(pattern, input.periodStart, input.periodEnd);
  if (!generated.ok) return generated;
  const workDates = generated.value.days.filter((day) => day.kind === "work").map((day) => day.workDate);

  const eligible = pool.filter((employee) => {
    const open = workDates.filter((date) => canAttend(employee, date, workMinutes, daysPerWeek, input.startMinute, endMinute));
    if (open.length > 0) return true;
    const contractDays = workDates.filter((date) => contractCoversDay(employee, date));
    if (contractDays.length === 0) {
      excluded.push({ name: employee.name, reason: "Sem contrato vigente no período." });
    } else if ((employee.contract?.dailyMinutes ?? 0) < workMinutes || (employee.contract?.weeklyMinutes ?? 0) < workMinutes * daysPerWeek) {
      excluded.push({ name: employee.name, reason: `A carga do contrato não cobre o turno de ${hoursLabel(workMinutes)}.` });
    } else if (workDates.every((date) => employee.absences.some((absence) => date >= absence.startsOn && date <= absence.endsOn))) {
      excluded.push({ name: employee.name, reason: "O período inteiro está em férias ou indisponibilidade." });
    } else {
      excluded.push({ name: employee.name, reason: "A disponibilidade não cobre o turno." });
    }
    return false;
  });

  if (eligible.length === 0) {
    const detail = excluded
      .slice(0, 8)
      .map((item) => `${item.name}: ${item.reason}`)
      .join(" ");
    return { ok: false, message: `Nenhum funcionário ativo deste estabelecimento pode entrar na escala automática. ${detail}` };
  }

  const assignments =
    coverage === "all_days"
      ? rotateAssignments(eligible, workDates, limits.restDays, minimumOnDuty, workMinutes, daysPerWeek, input.startMinute, endMinute)
      : eligible.flatMap((employee) =>
          workDates
            .filter((date) => canAttend(employee, date, workMinutes, daysPerWeek, input.startMinute, endMinute))
            .map((workDate) => ({ employeeId: employee.id, workDate })),
        );

  const scheduled = new Set(assignments.map((item) => item.employeeId));
  for (const employee of eligible) {
    if (!scheduled.has(employee.id)) excluded.push({ name: employee.name, reason: "Não sobrou dia dentro da jornada e do descanso." });
  }

  const byDate = new Map<string, number>();
  for (const item of assignments) byDate.set(item.workDate, (byDate.get(item.workDate) ?? 0) + 1);
  const coverageGaps = workDates
    .filter((date) => (byDate.get(date) ?? 0) < minimumOnDuty)
    .map((date) => ({ date, onDuty: byDate.get(date) ?? 0, required: minimumOnDuty }));
  const salaryNote = eligible.some((employee) => scheduled.has(employee.id) && (employee.contract?.weeklyMinutes ?? 0) > workMinutes * daysPerWeek);
  const shiftNote =
    workMinutes < limits.ordinary
      ? `O turno ficou em ${hoursLabel(workMinutes)} para caber no menor contrato, sem passar do teto legal de ${hoursLabel(limits.ordinary)}.`
      : null;
  const sundayNote = limits.restDays >= 2 && assignments.some((item) => weekdayIndex(item.workDate) === 0);

  return {
    ok: true,
    value: {
      minimumRestMinutes: limits.minimumRestMinutes,
      pattern,
      generated: generated.value,
      assignments,
      notice: { excluded, salaryNote, coverageGaps, shiftNote, sundayNote },
    },
  };
}

function hoursLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return `${hours} horas`;
  return `${hours}h${String(rest).padStart(2, "0")}`;
}

function contractCovers(employee: ProposalEmployee, start: string, end: string) {
  const contract = employee.contract;
  return contract != null && contract.validFrom <= start && (contract.validTo == null || contract.validTo >= end);
}

function contractCoversDay(employee: ProposalEmployee, date: string) {
  const contract = employee.contract;
  return contract != null && contract.validFrom <= date && (contract.validTo == null || contract.validTo >= date);
}

function canAttend(employee: ProposalEmployee, date: string, workMinutes: number, daysPerWeek: number, startMinute: number, endMinute: number) {
  const contract = employee.contract;
  if (!contractCoversDay(employee, date) || !contract) return false;
  if (contract.dailyMinutes < workMinutes || contract.weeklyMinutes < workMinutes * daysPerWeek) return false;
  if (employee.absences.some((absence) => date >= absence.startsOn && date <= absence.endsOn)) return false;
  return windowAllows(employee.windows, date, startMinute, endMinute);
}

function windowAllows(windows: ProposalWindow[], date: string, startMinute: number, endMinute: number) {
  const weekday = weekdayIndex(date);
  const applicable = windows.filter(
    (window) => window.weekday === weekday && window.validFrom <= date && (window.validTo == null || window.validTo >= date),
  );
  if (applicable.length === 0) return true;
  const finish = endMinute > startMinute ? endMinute : endMinute + 1440;
  return applicable.some((window) => {
    const windowEnd = window.endMinute > window.startMinute ? window.endMinute : window.endMinute + 1440;
    return window.startMinute <= startMinute && windowEnd >= finish;
  });
}

function rotateAssignments(
  employees: ProposalEmployee[],
  workDates: string[],
  restTarget: number,
  minimumOnDuty: number,
  workMinutes: number,
  daysPerWeek: number,
  startMinute: number,
  endMinute: number,
) {
  const weeks = new Map<string, string[]>();
  for (const date of workDates) {
    const start = addIsoDays(date, -weekdayIndex(date));
    weeks.set(start, [...(weeks.get(start) ?? []), date]);
  }
  const assignments: { employeeId: string; workDate: string }[] = [];
  let weekIndex = 0;
  for (const [start, rawDates] of [...weeks.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const dates = [...rawDates].sort();
    const onDuty = new Map<string, Set<string>>();
    for (const date of dates) {
      onDuty.set(
        date,
        new Set(employees.filter((employee) => canAttend(employee, date, workMinutes, daysPerWeek, startMinute, endMinute)).map((employee) => employee.id)),
      );
    }
    const fullWeek = dates.length === 7 && addIsoDays(start, 6) === dates[dates.length - 1];
    if (fullWeek && restTarget >= 1) {
      const sunday = dates.find((date) => weekdayIndex(date) === 0);
      const sundayDuty = sunday ? onDuty.get(sunday) : undefined;
      if (sunday && sundayDuty) {
        const can = [...sundayDuty];
        const must = Math.min(can.length, minimumOnDuty);
        const offset = can.length === 0 ? 0 : weekIndex % can.length;
        const rotated = [...can.slice(offset), ...can.slice(0, offset)];
        const keep = new Set(rotated.slice(0, must));
        for (const id of can) {
          if (!keep.has(id)) sundayDuty.delete(id);
        }
      }
      const cap = 7 - restTarget;
      for (const employee of employees) {
        let guard = 0;
        while (dates.filter((date) => onDuty.get(date)?.has(employee.id)).length > cap && guard < 14) {
          guard += 1;
          const working = dates.filter((date) => onDuty.get(date)?.has(employee.id));
          const safe = working.filter((date) => (onDuty.get(date)?.size ?? 0) - 1 >= minimumOnDuty);
          const choices = (safe.length > 0 ? safe : working).slice().sort((left, right) => {
            const load = (onDuty.get(right)?.size ?? 0) - (onDuty.get(left)?.size ?? 0);
            return load || left.localeCompare(right);
          });
          const choice = choices[0];
          if (!choice) break;
          onDuty.get(choice)?.delete(employee.id);
        }
      }
    }
    for (const date of dates) {
      for (const employeeId of onDuty.get(date) ?? []) assignments.push({ employeeId, workDate: date });
    }
    weekIndex += 1;
  }
  return assignments;
}

function limitsFor(adoptions: AdoptedRule[], dates: string[]) {
  const signatures: string[] = [];
  let ordinary = 0;
  let weeklyMax = 0;
  let restDays = 1;
  let minimumRestMinutes = 0;
  let breakRule: MeterParameters["intra_shift_break"] | null = null;

  for (const date of dates) {
    const rest = covering(adoptions, "weekly_rest", date);
    const day = covering(adoptions, "daily_work_minutes", date);
    const week = covering(adoptions, "weekly_work_minutes", date);
    const pause = covering(adoptions, "intra_shift_break", date);
    const between = covering(adoptions, "inter_shift_rest", date);
    for (const decision of [rest, day, week, pause, between]) {
      if (decision.kind === "invalid") return decision;
      if (decision.kind === "conflict") return { ok: false as const, message: conflictMessage(decision.code) };
      if (decision.kind === "missing") return { ok: false as const, message: missingMessage };
    }
    if (rest.kind !== "one" || day.kind !== "one" || week.kind !== "one" || pause.kind !== "one" || between.kind !== "one") {
      return { ok: false as const, message: missingMessage };
    }
    const nextOrdinary = day.parameters.ordinaryMinutes ?? day.parameters.maxMinutes;
    const nextRestDays = rest.parameters.minimumDays ?? 1;
    const signature = [nextOrdinary, week.parameters.maxMinutes, nextRestDays, between.parameters.minimumMinutes, JSON.stringify(pause.parameters)].join("|");
    signatures.push(signature);
    ordinary = nextOrdinary;
    weeklyMax = week.parameters.maxMinutes;
    restDays = nextRestDays;
    minimumRestMinutes = between.parameters.minimumMinutes;
    breakRule = pause.parameters;
  }

  if (new Set(signatures).size > 1) return { ok: false as const, message: phaseMessage };
  if (!breakRule || minimumRestMinutes < 60 || minimumRestMinutes > 2880) {
    return { ok: false as const, message: "O descanso entre jornadas precisa ficar entre 1 e 48 horas." };
  }
  const pause = breakRule;
  return {
    ok: true as const,
    ordinary,
    weeklyMax,
    restDays,
    minimumRestMinutes,
    breakFor(workMinutes: number) {
      const long = pause.appliesWhen === "above" ? workMinutes > pause.appliesFromMinutes : workMinutes >= pause.appliesFromMinutes;
      if (long) return pause.minimumMinutes;
      if (pause.shortAppliesAboveMinutes != null && pause.shortMinimumMinutes != null && workMinutes > pause.shortAppliesAboveMinutes) {
        return pause.shortMinimumMinutes;
      }
      return 0;
    },
  };
}

function conflictMessage(code: LegalMeterCode) {
  return `Há duas regras de ${meterLabels[code].toLocaleLowerCase("pt-BR")} com a mesma prioridade. A escala não foi gerada.`;
}

function rawParameters(rule: AdoptedRule) {
  const override = rule.overrides;
  const useOverride =
    override != null && typeof override === "object" && !Array.isArray(override) && Object.keys(override).length > 0;
  return useOverride ? override : rule.parameters;
}

function covering<Code extends LegalMeterCode>(adoptions: AdoptedRule[], code: Code, date: string) {
  const matching = adoptions.filter(
    (rule) => rule.code === code && date >= rule.validFrom && (rule.validTo == null || date <= rule.validTo),
  );
  if (matching.length === 0) return { kind: "missing" as const };
  const top = Math.max(...matching.map((rule) => rule.priority));
  const chosen = matching.filter((rule) => rule.priority === top);
  if (chosen.length !== 1) return { kind: "conflict" as const, code };
  const rule = chosen[0];
  if (!rule) return { kind: "missing" as const };
  const parsed = parseMeterParameters(code, rawParameters(rule), rule.name);
  if (!parsed.ok) return { ok: false as const, kind: "invalid" as const, message: parsed.message };
  return { kind: "one" as const, parameters: parsed.parameters as MeterParameters[Code] };
}
