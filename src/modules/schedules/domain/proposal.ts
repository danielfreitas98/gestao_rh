import type { AdoptedRule } from "@/modules/compliance/domain/engine";
import { meterLabels, parseMeterParameters, type LegalMeterCode, type MeterParameters } from "@/modules/compliance/domain/parameters";
import { generateScheduleDays, type GeneratedSchedule, type SchedulePattern } from "@/modules/schedules/domain/cycle";
import { eachIsoDate, weekdayIndex } from "@/modules/schedules/domain/time";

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

export type ProposalNotice = {
  excluded: { name: string; reason: string }[];
  salaryNote: boolean;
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
};

const missingMessage = "Adote a jornada 5x2 em Conformidade antes de gerar a escala.";
const coverageMessage =
  "O período precisa estar inteiro sob o descanso de dois dias da jornada 5x2. Escolha datas dentro da vigência adotada.";

export function readProposalNotice(snapshot: unknown): ProposalNotice | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const proposal = (snapshot as { proposal?: unknown }).proposal;
  if (!proposal || typeof proposal !== "object") return null;
  const record = proposal as { excluded?: unknown; salaryNote?: unknown };
  if (!Array.isArray(record.excluded) || typeof record.salaryNote !== "boolean") return null;
  const excluded = record.excluded.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { name?: unknown; reason?: unknown };
    if (typeof row.name !== "string" || typeof row.reason !== "string") return [];
    return [{ name: row.name, reason: row.reason }];
  });
  return { excluded, salaryNote: record.salaryNote };
}

export function jornadaRestStart(adoptions: AdoptedRule[]) {
  const dates = adoptions.flatMap((rule) => {
    if (rule.code !== "weekly_rest") return [];
    const parameters = rule.parameters;
    if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) return [];
    const days = (parameters as { minimumDays?: unknown }).minimumDays;
    if (typeof days !== "number" || days < 2) return [];
    return [rule.validFrom];
  });
  return dates.sort()[0] ?? null;
}

export function proposeAutomaticSchedule(input: ProposalInput): { ok: true; value: ProposedSchedule } | { ok: false; message: string } {
  if (!Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute > 1439) {
    return { ok: false, message: "Informe o horário de entrada." };
  }

  const dates = eachIsoDate(input.periodStart, input.periodEnd);
  if (dates.length === 0 || dates.length > 366) {
    return { ok: false, message: "O período da escala precisa ter entre 1 e 366 dias." };
  }

  const limits = limitsFor(input.adoptions, dates);
  if (!limits.ok) return limits;

  const workMinutes = Math.min(limits.dailyMaxMinutes, Math.floor(limits.weeklyMaxMinutes / 5));
  if (workMinutes < 1) return { ok: false, message: "A jornada adotada não tem duração diária para cinco dias." };
  const breakMinutes = workMinutes >= limits.breakAppliesFromMinutes ? limits.breakMinimumMinutes : 0;
  const presence = workMinutes + breakMinutes;
  if (input.startMinute + presence >= 1440) {
    return { ok: false, message: "O turno proposto cruza a meia-noite. Escolha um horário de entrada mais cedo." };
  }

  const pattern: SchedulePattern = {
    type: "weekly_5x2",
    shift: {
      key: "jornada",
      name: "Jornada 5x2",
      startMinute: input.startMinute,
      endMinute: input.startMinute + presence,
      breakMinutes,
    },
  };
  const generated = generateScheduleDays(pattern, input.periodStart, input.periodEnd);
  if (!generated.ok) return generated;

  const endMinute = pattern.shift.endMinute;
  const workDates = generated.value.days.filter((day) => day.kind === "work").map((day) => day.workDate);
  const excluded: { name: string; reason: string }[] = [];
  const included: ProposalEmployee[] = [];

  for (const employee of [...input.employees].sort((left, right) => left.name.localeCompare(right.name, "pt-BR"))) {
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
    const contract = employee.contract;
    const contractCovers =
      contract != null &&
      contract.validFrom <= input.periodStart &&
      (contract.validTo == null || contract.validTo >= input.periodEnd);
    if (!contractCovers || !contract) {
      excluded.push({ name: employee.name, reason: "Sem contrato vigente em todo o período." });
      continue;
    }
    if (contract.dailyMinutes < workMinutes || contract.weeklyMinutes < workMinutes * 5) {
      excluded.push({ name: employee.name, reason: `A carga do contrato não cobre o turno de ${hoursLabel(workMinutes)}.` });
      continue;
    }
    if (!windowsFit(employee.windows, workDates, input.startMinute, endMinute)) {
      excluded.push({ name: employee.name, reason: "A disponibilidade não cobre o turno de segunda a sexta." });
      continue;
    }
    const openDates = workDates.filter((date) => !employee.absences.some((absence) => date >= absence.startsOn && date <= absence.endsOn));
    if (openDates.length === 0) {
      excluded.push({ name: employee.name, reason: "O período inteiro está em férias ou indisponibilidade." });
      continue;
    }
    included.push(employee);
  }

  if (included.length === 0) {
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

  const assignments = included.flatMap((employee) =>
    workDates
      .filter((date) => !employee.absences.some((absence) => date >= absence.startsOn && date <= absence.endsOn))
      .map((workDate) => ({ employeeId: employee.id, workDate })),
  );
  const salaryNote = included.some((employee) => (employee.contract?.weeklyMinutes ?? 0) > workMinutes * 5);

  return {
    ok: true,
    value: {
      minimumRestMinutes: limits.minimumRestMinutes,
      pattern,
      generated: generated.value,
      assignments,
      notice: { excluded, salaryNote },
    },
  };
}

function hoursLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return `${hours} horas`;
  return `${hours}h${String(rest).padStart(2, "0")}`;
}

function windowsFit(windows: ProposalWindow[], workDates: string[], startMinute: number, endMinute: number) {
  for (const date of workDates) {
    const weekday = weekdayIndex(date);
    const applicable = windows.filter(
      (window) => window.weekday === weekday && window.validFrom <= date && (window.validTo == null || window.validTo >= date),
    );
    if (applicable.length === 0) continue;
    const fits = applicable.some((window) => window.startMinute <= startMinute && window.endMinute >= endMinute);
    if (!fits) return false;
  }
  return true;
}

function limitsFor(adoptions: AdoptedRule[], dates: string[]) {
  const daily: number[] = [];
  const weekly: number[] = [];
  const breakMinimums: number[] = [];
  const breakFrom: number[] = [];
  const rests: number[] = [];

  for (const date of dates) {
    const rest = covering(adoptions, "weekly_rest", date);
    if (rest.kind === "invalid") return rest;
    if (rest.kind === "conflict") return { ok: false as const, message: conflictMessage("weekly_rest") };
    if (rest.kind !== "one" || rest.parameters.minimumDays == null || rest.parameters.minimumDays < 2) {
      return { ok: false as const, message: hasTwoDayRest(adoptions) ? coverageMessage : missingMessage };
    }

    const day = covering(adoptions, "daily_work_minutes", date);
    const week = covering(adoptions, "weekly_work_minutes", date);
    const pause = covering(adoptions, "intra_shift_break", date);
    const between = covering(adoptions, "inter_shift_rest", date);
    for (const decision of [day, week, pause, between]) {
      if (decision.kind === "invalid") return decision;
      if (decision.kind === "conflict") return { ok: false as const, message: conflictMessage(decision.code) };
      if (decision.kind === "missing") return { ok: false as const, message: missingMessage };
    }
    if (day.kind !== "one" || week.kind !== "one" || pause.kind !== "one" || between.kind !== "one") {
      return { ok: false as const, message: missingMessage };
    }
    daily.push(day.parameters.maxMinutes);
    weekly.push(week.parameters.maxMinutes);
    breakMinimums.push(pause.parameters.minimumMinutes);
    breakFrom.push(pause.parameters.appliesFromMinutes);
    rests.push(between.parameters.minimumMinutes);
  }

  const minimumRestMinutes = Math.min(...rests);
  if (minimumRestMinutes < 60 || minimumRestMinutes > 2880) {
    return { ok: false as const, message: "O descanso mínimo adotado precisa ficar entre 1 e 48 horas." };
  }

  return {
    ok: true as const,
    dailyMaxMinutes: Math.min(...daily),
    weeklyMaxMinutes: Math.min(...weekly),
    breakMinimumMinutes: Math.max(...breakMinimums),
    breakAppliesFromMinutes: Math.min(...breakFrom),
    minimumRestMinutes,
  };
}

function hasTwoDayRest(adoptions: AdoptedRule[]) {
  return adoptions.some((rule) => {
    if (rule.code !== "weekly_rest") return false;
    const parameters = rawParameters(rule);
    if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) return false;
    const days = (parameters as { minimumDays?: unknown }).minimumDays;
    return typeof days === "number" && days >= 2;
  });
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
