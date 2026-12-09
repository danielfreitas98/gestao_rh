import { compareAttendance, type RealizedContext } from "@/modules/attendance/domain/realized";
import { addIsoDays, eachIsoDate, restMinutes, weekdayIndex } from "@/modules/schedules/domain/time";

import { distributeBreak, nightMinutesByDate, presenceByLocalDate, restCoversDate, weeklyRestGaps } from "./intervals";
import { isLegalMeterCode, legalMeterCodes, meterLabels, parseMeterParameters, type LegalMeterCode, type MeterParameters } from "./parameters";

export type Severity = "info" | "attention" | "critical";
export type OccurrenceClass = "labor_rule" | "contract" | "allocation" | "parameterization" | "adoption_conflict" | "attendance";

export type AdoptedRule = {
  ruleVersionId: string;
  code: string;
  name: string;
  legalBasis: string;
  validFrom: string;
  validTo: string | null;
  priority: number;
  severity: Severity;
  parameters: unknown;
  overrides: unknown;
};

export type AnalysisAssignment = {
  employeeId: string;
  employeeName: string;
  startsAt: string;
  endsAt: string;
  breakMinutes: number | null;
};

export type AnalysisInput = {
  timeZone: string;
  periodStart: string;
  periodEnd: string;
  assignments: AnalysisAssignment[];
  adoptions: AdoptedRule[];
  holidays: { date: string; establishmentId: string | null }[];
  establishmentId: string;
  contracts: { employeeId: string; weeklyMinutes: number; validFrom: string; validTo: string | null }[];
  realized?: RealizedContext;
  meters?: readonly LegalMeterCode[];
};

export type OccurrenceDraft = {
  employeeId: string | null;
  employeeName: string | null;
  workDate: string | null;
  class: OccurrenceClass;
  severity: Severity;
  code: string;
  ruleVersionId: string | null;
  message: string;
  measured: Record<string, number | string | null>;
};

type ReadyRule = AdoptedRule & { parameters: MeterParameters[LegalMeterCode] };

type DayTotal = { presence: number; work: number | null };

function weekStart(date: string, weekday: number) {
  return addIsoDays(date, -((weekdayIndex(date) - weekday + 7) % 7));
}

function covers(rule: AdoptedRule, date: string) {
  return date >= rule.validFrom && (rule.validTo === null || date <= rule.validTo);
}

function effective(rules: ReadyRule[], code: LegalMeterCode, date: string) {
  const matching = rules.filter((rule) => rule.code === code && covers(rule, date));
  if (matching.length === 0) return { kind: "missing" as const };
  const top = Math.max(...matching.map((rule) => rule.priority));
  const chosen = matching.filter((rule) => rule.priority === top);
  if (chosen.length > 1) return { kind: "conflict" as const, rules: chosen };
  const chosenRule = chosen[0];
  if (!chosenRule) return { kind: "missing" as const };
  return { kind: "one" as const, rule: chosenRule };
}

function dayTotals(input: AnalysisInput, employeeId: string) {
  const totals = new Map<string, DayTotal>();
  const own = input.assignments.filter((item) => item.employeeId === employeeId);
  for (const item of own) {
    const presence = presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone);
    const slices =
      item.breakMinutes == null
        ? presence.map((part) => ({ date: part.date, presence: part.minutes, work: null as number | null }))
        : item.breakMinutes >= presence.reduce((sum, part) => sum + part.minutes, 0)
          ? presence.map((part) => ({ date: part.date, presence: part.minutes, work: 0 }))
          : distributeBreak(presence, item.breakMinutes);
    for (const slice of slices) {
      if (slice.date < input.periodStart || slice.date > input.periodEnd) continue;
      const current = totals.get(slice.date) ?? { presence: 0, work: 0 };
      current.presence += slice.presence;
      current.work = current.work == null || slice.work == null ? null : current.work + slice.work;
      totals.set(slice.date, current);
    }
  }
  return totals;
}

function breakExceedsPresence(item: AnalysisAssignment, timeZone: string) {
  if (item.breakMinutes == null) return false;
  const presence = presenceByLocalDate(item.startsAt, item.endsAt, timeZone).reduce((sum, part) => sum + part.minutes, 0);
  return item.breakMinutes >= presence;
}

export function analyze(input: AnalysisInput): { ok: true; occurrences: OccurrenceDraft[] } | { ok: false; message: string } {
  const meterSet = new Set<string>(input.meters ?? legalMeterCodes);
  const ready: ReadyRule[] = [];
  for (const adoption of input.adoptions) {
    if (!isLegalMeterCode(adoption.code)) {
      return { ok: false, message: `O parâmetro da regra ${adoption.name} não passou na validação. Nenhuma ocorrência foi gravada.` };
    }
    if (!meterSet.has(adoption.code)) continue;
    const overrideRecord = adoption.overrides;
    const useOverride =
      overrideRecord != null &&
      typeof overrideRecord === "object" &&
      !Array.isArray(overrideRecord) &&
      Object.keys(overrideRecord).length > 0;
    const raw = useOverride ? overrideRecord : adoption.parameters;
    const parsed = parseMeterParameters(adoption.code, raw, adoption.name);
    if (!parsed.ok) return parsed;
    ready.push({ ...adoption, parameters: parsed.parameters });
  }

  const occurrences: OccurrenceDraft[] = [];
  const employees = [...new Map(input.assignments.map((item) => [item.employeeId, item.employeeName])).entries()];

  for (const code of legalMeterCodes) {
    if (!meterSet.has(code)) continue;
    const anyCover = eachIsoDate(input.periodStart, input.periodEnd).some((date) => effective(ready, code, date).kind !== "missing");
    if (!anyCover) {
      occurrences.push({
        employeeId: null,
        employeeName: null,
        workDate: null,
        class: "parameterization",
        severity: "info",
        code,
        ruleVersionId: null,
        message: `${meterLabels[code]} ainda não foi adotada. Sem adoção, não há ocorrência trabalhista.`,
        measured: {},
      });
    }
  }

  for (const [employeeId, employeeName] of employees) {
    const totals = dayTotals(input, employeeId);
    const own = input.assignments
      .filter((item) => item.employeeId === employeeId)
      .sort((left, right) => left.startsAt.localeCompare(right.startsAt) || left.endsAt.localeCompare(right.endsAt));

    if (own.some((item) => item.breakMinutes == null)) {
      occurrences.push({
        employeeId,
        employeeName,
        workDate: null,
        class: "parameterization",
        severity: "info",
        code: "intra_shift_break",
        ruleVersionId: null,
        message: "Intervalo não informado. A jornada diária e a semanal não foram classificadas para esta pessoa.",
        measured: {},
      });
    }
    for (const item of own.filter((entry) => breakExceedsPresence(entry, input.timeZone))) {
      occurrences.push({
        employeeId,
        employeeName,
        workDate: presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone)[0]?.date ?? null,
        class: "parameterization",
        severity: "info",
        code: "intra_shift_break",
        ruleVersionId: null,
        message: "O intervalo informado é maior que a presença no turno.",
        measured: { breakMinutes: item.breakMinutes },
      });
    }

    const nightWork = nightWorkByDate(input, own, ready);
    const journeys = new Map<string, number>();
    for (const item of own) {
      if (item.breakMinutes == null || breakExceedsPresence(item, input.timeZone)) continue;
      const parts = presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone);
      const presence = parts.reduce((sum, part) => sum + part.minutes, 0);
      const startDate = parts[0]?.date;
      if (!startDate || presence <= 0 || startDate < input.periodStart || startDate > input.periodEnd) continue;
      const decision = effective(ready, "night_work_window", startDate);
      const nightMinutes =
        decision.kind === "one" && (decision.rule.parameters as MeterParameters["night_work_window"]).countsReducedHour
          ? nightMinutesByDate(
              item.startsAt,
              item.endsAt,
              input.timeZone,
              (decision.rule.parameters as MeterParameters["night_work_window"]).startMinute,
              (decision.rule.parameters as MeterParameters["night_work_window"]).endMinute,
            ).reduce((sum, part) => sum + part.minutes, 0)
          : 0;
      const work = presence - item.breakMinutes + Math.round((nightMinutes * (presence - item.breakMinutes)) / presence / 7);
      journeys.set(startDate, (journeys.get(startDate) ?? 0) + work);
    }
    for (const [date, workMinutes] of journeys) {
      const daily = effective(ready, "daily_work_minutes", date);
      if (daily.kind === "conflict") {
        occurrences.push(conflict(employeeId, employeeName, date, "daily_work_minutes"));
        continue;
      }
      if (daily.kind !== "one") continue;
      const parameters = daily.rule.parameters as MeterParameters["daily_work_minutes"];
      if (workMinutes > parameters.maxMinutes) {
        occurrences.push(labor(employeeId, employeeName, date, daily.rule, { workMinutes }));
      } else if (parameters.ordinaryMinutes != null && workMinutes > parameters.ordinaryMinutes) {
        occurrences.push({
          employeeId,
          employeeName,
          workDate: date,
          class: "labor_rule",
          severity: "attention",
          code: daily.rule.code,
          ruleVersionId: daily.rule.ruleVersionId,
          message: "A jornada passa da duração normal e permanece no limite de 2 horas extras da CLT, art. 59, que depende de acordo escrito.",
          measured: { workMinutes, ordinaryMinutes: parameters.ordinaryMinutes, maxMinutes: parameters.maxMinutes },
        });
      }
    }

    for (const [date, total] of totals) {
      if (total.presence <= 0) continue;
      const sunday = effective(ready, "sunday_work", date);
      if (sunday.kind === "conflict") occurrences.push(conflict(employeeId, employeeName, date, "sunday_work"));
      else if (sunday.kind === "one") flagPolicy(occurrences, employeeId, employeeName, date, sunday.rule, "Trabalho no domingo pede revisão.", "Trabalho no domingo.");

      const holiday = input.holidays.find((item) => item.date === date && (item.establishmentId == null || item.establishmentId === input.establishmentId));
      const holidayRule = effective(ready, "holiday_work", date);
      if (holiday && holidayRule.kind === "conflict") occurrences.push(conflict(employeeId, employeeName, date, "holiday_work"));
      else if (holiday && holidayRule.kind === "one") flagPolicy(occurrences, employeeId, employeeName, date, holidayRule.rule, "Trabalho no feriado pede revisão.", "Trabalho no feriado.");
    }

    for (const item of own) {
      const presence = presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone).reduce((sum, part) => sum + part.minutes, 0);
      const startDate = presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone)[0]?.date;
      if (!startDate) continue;
      const breakRule = effective(ready, "intra_shift_break", startDate);
      if (breakRule.kind === "conflict") occurrences.push(conflict(employeeId, employeeName, startDate, "intra_shift_break"));
      else if (breakRule.kind === "one" && item.breakMinutes != null && !breakExceedsPresence(item, input.timeZone)) {
        const parameters = breakRule.rule.parameters as MeterParameters["intra_shift_break"];
        const work = presence - item.breakMinutes;
        const basis = parameters.measuredOn === "work" ? work : presence;
        const longApplies =
          parameters.appliesWhen === "above" ? basis > parameters.appliesFromMinutes : basis >= parameters.appliesFromMinutes;
        if (longApplies && item.breakMinutes < parameters.minimumMinutes) {
          occurrences.push(labor(employeeId, employeeName, startDate, breakRule.rule, { breakMinutes: item.breakMinutes, workMinutes: work }));
        } else if (
          !longApplies &&
          parameters.shortAppliesAboveMinutes != null &&
          parameters.shortMinimumMinutes != null &&
          basis > parameters.shortAppliesAboveMinutes &&
          item.breakMinutes < parameters.shortMinimumMinutes
        ) {
          occurrences.push(labor(employeeId, employeeName, startDate, breakRule.rule, { breakMinutes: item.breakMinutes, workMinutes: work }));
        }
        if (longApplies && parameters.maximumMinutes != null && item.breakMinutes > parameters.maximumMinutes) {
          occurrences.push({
            employeeId,
            employeeName,
            workDate: startDate,
            class: "labor_rule",
            severity: "attention",
            code: breakRule.rule.code,
            ruleVersionId: breakRule.rule.ruleVersionId,
            message: "CLT art. 71: o intervalo de quem trabalha mais de 6 horas não pode passar de 2 horas, salvo acordo.",
            measured: { breakMinutes: item.breakMinutes, maximumMinutes: parameters.maximumMinutes },
          });
        }
      }
    }

    for (let index = 0; index < own.length; index += 1) {
      for (let next = index + 1; next < own.length; next += 1) {
        if (own[index].startsAt < own[next].endsAt && own[index].endsAt > own[next].startsAt) {
          occurrences.push({
            employeeId,
            employeeName,
            workDate: presenceByLocalDate(own[index].startsAt, own[index].endsAt, input.timeZone)[0]?.date ?? null,
            class: "allocation",
            severity: "critical",
            code: "schedule_overlap",
            ruleVersionId: null,
            message: "Conflito de alocação: a mesma pessoa está em dois turnos ao mesmo tempo.",
            measured: {},
          });
        }
      }
      if (index === 0) continue;
      const gap = restMinutes(own[index - 1].endsAt, own[index].startsAt);
      if (gap <= 0) continue;
      const date = presenceByLocalDate(own[index].startsAt, own[index].endsAt, input.timeZone)[0]?.date;
      if (!date) continue;
      const rest = effective(ready, "inter_shift_rest", date);
      if (rest.kind === "conflict") occurrences.push(conflict(employeeId, employeeName, date, "inter_shift_rest"));
      else if (rest.kind === "one" && gap < (rest.rule.parameters as MeterParameters["inter_shift_rest"]).minimumMinutes) {
        occurrences.push(labor(employeeId, employeeName, date, rest.rule, { restMinutes: gap }));
      }
    }

    const weekBuckets = new Map<string, string[]>();
    for (const date of totals.keys()) {
      const decision = effective(ready, "weekly_work_minutes", date);
      if (decision.kind === "conflict") occurrences.push(conflict(employeeId, employeeName, date, "weekly_work_minutes"));
      const weekday =
        decision.kind === "one"
          ? (decision.rule.parameters as MeterParameters["weekly_work_minutes"]).weekStartWeekday
          : 0;
      const start = weekStart(date, weekday);
      weekBuckets.set(start, [...(weekBuckets.get(start) ?? []), date]);
    }
    for (const [start, dates] of weekBuckets) {
      const measured = dates.map((date) => totals.get(date)).filter((item): item is DayTotal => Boolean(item));
      if (measured.length === 0 || measured.some((item) => item.work == null)) continue;
      const clockMinutes = measured.reduce((sum, item) => sum + (item.work ?? 0), 0);
      const minutes = dates.reduce((sum, date) => {
        const total = totals.get(date);
        if (!total || total.work == null) return sum;
        return sum + adjustedWork(ready, date, total.work, nightWork);
      }, 0);
      const anchor = [...dates].sort()[0] ?? start;
      const decision = effective(ready, "weekly_work_minutes", anchor);
      if (
        decision.kind === "one" &&
        minutes > (decision.rule.parameters as MeterParameters["weekly_work_minutes"]).maxMinutes
      ) {
        occurrences.push(labor(employeeId, employeeName, anchor, decision.rule, { workMinutes: minutes }));
      }
      const contract = input.contracts.find(
        (item) => item.employeeId === employeeId && item.validFrom <= anchor && (item.validTo == null || item.validTo >= anchor),
      );
      if (!contract) {
        occurrences.push({
          employeeId,
          employeeName,
          workDate: anchor,
          class: "parameterization",
          severity: "info",
          code: "contract_weekly_divergence",
          ruleVersionId: null,
          message: "Não há contrato vigente para comparar a semana.",
          measured: { workMinutes: clockMinutes },
        });
      } else if (clockMinutes > contract.weeklyMinutes) {
        occurrences.push({
          employeeId,
          employeeName,
          workDate: anchor,
          class: "contract",
          severity: "attention",
          code: "contract_weekly_divergence",
          ruleVersionId: null,
          message: "A semana medida passa da carga do contrato.",
          measured: { workMinutes: clockMinutes, contractMinutes: contract.weeklyMinutes },
        });
      }
    }

    const restRuleSample = ready.find((rule) => rule.code === "weekly_rest");
    if (restRuleSample) {
      const first = weekStart(input.periodStart, (restRuleSample.parameters as MeterParameters["weekly_rest"]).weekStartWeekday);
      for (let start = first; start <= input.periodEnd; start = addIsoDays(start, 7)) {
        const weekEnd = addIsoDays(start, 6);
        if (start < input.periodStart || weekEnd > input.periodEnd) continue;
        const decision = effective(ready, "weekly_rest", start);
        if (decision.kind === "conflict") {
          occurrences.push(conflict(employeeId, employeeName, start, "weekly_rest"));
          continue;
        }
        if (decision.kind !== "one") continue;
        const parameters = decision.rule.parameters as MeterParameters["weekly_rest"];
        const gaps = weeklyRestGaps(own, start, input.timeZone);
        const minimum = parameters.minimumHours * 60;
        const longest = gaps.reduce((value, gap) => Math.max(value, gap.minutes), 0);
        if (parameters.minimumDays != null) {
          const restDays = gaps.filter((gap) => gap.minutes >= minimum).length;
          if (restDays < parameters.minimumDays) {
            occurrences.push(labor(employeeId, employeeName, start, decision.rule, { restDays }));
          }
          if (parameters.preferSunday && parameters.weekStartWeekday === 0 && !restCoversDate(gaps, start, input.timeZone)) {
            occurrences.push({
              employeeId,
              employeeName,
              workDate: start,
              class: "labor_rule",
              severity: "attention",
              code: decision.rule.code,
              ruleVersionId: decision.rule.ruleVersionId,
              message: "O descanso semanal prefere o domingo. Nenhum intervalo de 24 horas cobre esse domingo.",
              measured: { restDays },
            });
          }
        } else if (longest < minimum) {
          occurrences.push(labor(employeeId, employeeName, start, decision.rule, { restMinutes: longest }));
        }
      }
    }

    for (const item of own) {
      const coveredDates = presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone).map((part) => part.date);
      for (const date of coveredDates) {
        if (date < input.periodStart || date > input.periodEnd) continue;
        const decision = effective(ready, "night_work_window", date);
        if (decision.kind === "conflict") {
          occurrences.push(conflict(employeeId, employeeName, date, "night_work_window"));
          continue;
        }
        if (decision.kind !== "one") continue;
        const parameters = decision.rule.parameters as MeterParameters["night_work_window"];
        const counted = nightMinutesByDate(
          item.startsAt,
          item.endsAt,
          input.timeZone,
          parameters.startMinute,
          parameters.endMinute,
        ).find((part) => part.date === date);
        if (counted && counted.minutes > parameters.flagAboveMinutes) {
          occurrences.push(labor(employeeId, employeeName, date, decision.rule, { nightMinutes: counted.minutes }));
        }
      }
    }

    let run = 0;
    for (const date of eachIsoDate(input.periodStart, input.periodEnd)) {
      const worked = (totals.get(date)?.presence ?? 0) > 0;
      run = worked ? run + 1 : 0;
      const decision = effective(ready, "consecutive_work_days", date);
      if (!worked || decision.kind === "missing") continue;
      if (decision.kind === "conflict") {
        occurrences.push(conflict(employeeId, employeeName, date, "consecutive_work_days"));
        continue;
      }
      const maxDays = (decision.rule.parameters as MeterParameters["consecutive_work_days"]).maxDays;
      if (run === maxDays + 1) occurrences.push(labor(employeeId, employeeName, date, decision.rule, { consecutiveDays: run }));
    }
  }

  if (input.realized) occurrences.push(...compareAttendance({ ...input, realized: input.realized }));

  return {
    ok: true,
    occurrences: occurrences.sort((left, right) =>
      [left.employeeId ?? "", left.workDate ?? "", left.class, left.code, left.message].join("|").localeCompare(
        [right.employeeId ?? "", right.workDate ?? "", right.class, right.code, right.message].join("|"),
      ),
    ),
  };
}

function nightWorkByDate(input: AnalysisInput, own: AnalysisAssignment[], rules: ReadyRule[]) {
  const totals = new Map<string, number>();
  for (const item of own) {
    if (item.breakMinutes == null || breakExceedsPresence(item, input.timeZone)) continue;
    const parts = presenceByLocalDate(item.startsAt, item.endsAt, input.timeZone);
    const presence = parts.reduce((sum, part) => sum + part.minutes, 0);
    if (presence <= 0) continue;
    const ratio = (presence - item.breakMinutes) / presence;
    for (const part of parts) {
      const decision = effective(rules, "night_work_window", part.date);
      if (decision.kind !== "one") continue;
      const parameters = decision.rule.parameters as MeterParameters["night_work_window"];
      if (!parameters.countsReducedHour) continue;
      const counted = nightMinutesByDate(
        item.startsAt,
        item.endsAt,
        input.timeZone,
        parameters.startMinute,
        parameters.endMinute,
      ).find((slice) => slice.date === part.date);
      if (!counted) continue;
      totals.set(part.date, (totals.get(part.date) ?? 0) + counted.minutes * ratio);
    }
  }
  return totals;
}

function adjustedWork(rules: ReadyRule[], date: string, work: number, nightWork: Map<string, number>) {
  const decision = effective(rules, "night_work_window", date);
  if (decision.kind !== "one") return work;
  const parameters = decision.rule.parameters as MeterParameters["night_work_window"];
  if (!parameters.countsReducedHour) return work;
  return work + Math.round((nightWork.get(date) ?? 0) / 7);
}

function labor(employeeId: string, employeeName: string, date: string, rule: ReadyRule, measured: Record<string, number | string | null>): OccurrenceDraft {
  return {
    employeeId,
    employeeName,
    workDate: date,
    class: "labor_rule",
    severity: rule.severity,
    code: rule.code,
    ruleVersionId: rule.ruleVersionId,
    message: rule.legalBasis,
    measured,
  };
}

function conflict(employeeId: string, employeeName: string, date: string, code: string): OccurrenceDraft {
  return {
    employeeId,
    employeeName,
    workDate: date,
    class: "adoption_conflict",
    severity: "attention",
    code,
    ruleVersionId: null,
    message: `Duas adoções de ${meterLabels[code as LegalMeterCode]} têm a mesma prioridade. Nenhuma foi escolhida.`,
    measured: {},
  };
}

function flagPolicy(
  occurrences: OccurrenceDraft[],
  employeeId: string,
  employeeName: string,
  date: string,
  rule: ReadyRule,
  conditionalMessage: string,
  forbiddenMessage: string,
) {
  const policy = (rule.parameters as MeterParameters["sunday_work"]).policy;
  if (policy === "allowed") return;
  occurrences.push({
    employeeId,
    employeeName,
    workDate: date,
    class: "labor_rule",
    severity: policy === "forbidden" ? rule.severity : "attention",
    code: rule.code,
    ruleVersionId: rule.ruleVersionId,
    message: policy === "forbidden" ? forbiddenMessage : conditionalMessage,
    measured: {},
  });
}
