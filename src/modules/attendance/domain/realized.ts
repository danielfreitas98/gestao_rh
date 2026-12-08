import { Temporal } from "temporal-polyfill";
import type { OccurrenceDraft } from "@/modules/compliance/domain/engine";
import { parseMeterParameters } from "@/modules/compliance/domain/parameters";
import { addIsoDays, weekdayIndex } from "@/modules/schedules/domain/time";

export type PunchMark = {
  employeeId: string;
  recordedAt: string;
  markType: "in" | "break_start" | "break_end" | "out" | "mark";
  approvalStatus: "pendente" | "aprovado" | "fora_do_raio";
};

export type ScheduleBlock = {
  employeeId: string;
  startsOn: string;
  endsOn: string;
};

export type RealizedContext = {
  punches: PunchMark[];
  blocks: ScheduleBlock[];
  lateToleranceMinutes: number | null;
};

type Interval = { start: string; minutes: number };

type ComparableInput = {
  timeZone: string;
  periodStart: string;
  periodEnd: string;
  assignments: { employeeId: string; employeeName: string; startsAt: string; endsAt: string }[];
  adoptions: {
    code: string;
    name: string;
    validFrom: string;
    validTo: string | null;
    priority: number;
    parameters: unknown;
    overrides: unknown;
  }[];
  contracts: { employeeId: string; weeklyMinutes: number; validFrom: string; validTo: string | null }[];
  realized: RealizedContext;
};

function localDate(instant: string, timeZone: string) {
  return Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

function minutesBetween(start: string, end: string) {
  const from = Temporal.Instant.from(start);
  const to = Temporal.Instant.from(end);
  return Math.round((to.epochMilliseconds - from.epochMilliseconds) / 60_000);
}

function draft(
  employeeId: string | null,
  employeeName: string | null,
  workDate: string | null,
  className: OccurrenceDraft["class"],
  severity: OccurrenceDraft["severity"],
  code: string,
  message: string,
  measured: Record<string, number | string | null> = {},
): OccurrenceDraft {
  return { employeeId, employeeName, workDate, class: className, severity, code, ruleVersionId: null, message, measured };
}

function pairApproved(punches: PunchMark[]): { ok: true; intervals: Interval[] } | { ok: false } {
  const approved = punches
    .filter((punch) => punch.approvalStatus === "aprovado")
    .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt) || left.markType.localeCompare(right.markType));
  if (approved.length === 0) return { ok: true, intervals: [] };
  const kinds = new Set(approved.map((punch) => punch.markType));
  if (kinds.has("mark") && [...kinds].some((kind) => kind !== "mark")) return { ok: false };
  if (kinds.has("mark")) {
    if (approved.length % 2 === 1) return { ok: false };
    const intervals: Interval[] = [];
    for (let index = 0; index < approved.length; index += 2) {
      const start = approved[index];
      const end = approved[index + 1];
      if (!start || !end) return { ok: false };
      const minutes = minutesBetween(start.recordedAt, end.recordedAt);
      if (minutes <= 0) return { ok: false };
      intervals.push({ start: start.recordedAt, minutes });
    }
    return { ok: true, intervals };
  }

  const intervals: Interval[] = [];
  let open: string | null = null;
  let breakStart: string | null = null;
  let breakMinutes = 0;
  for (const punch of approved) {
    if (punch.markType === "in") {
      if (open) return { ok: false };
      open = punch.recordedAt;
      breakStart = null;
      breakMinutes = 0;
    } else if (punch.markType === "break_start") {
      if (!open || breakStart) return { ok: false };
      breakStart = punch.recordedAt;
    } else if (punch.markType === "break_end") {
      if (!open || !breakStart) return { ok: false };
      const gap = minutesBetween(breakStart, punch.recordedAt);
      if (gap < 0) return { ok: false };
      breakMinutes += gap;
      breakStart = null;
    } else if (punch.markType === "out") {
      if (!open || breakStart) return { ok: false };
      const span = minutesBetween(open, punch.recordedAt);
      if (span <= 0) return { ok: false };
      intervals.push({ start: open, minutes: Math.max(span - breakMinutes, 0) });
      open = null;
      breakMinutes = 0;
    } else {
      return { ok: false };
    }
  }
  if (open) return { ok: false };
  return { ok: true, intervals };
}

function weekStart(date: string, weekday: number) {
  return addIsoDays(date, -((weekdayIndex(date) - weekday + 7) % 7));
}

function weeklyCeiling(date: string, adoptions: ComparableInput["adoptions"]) {
  const matching = adoptions.filter((rule) => rule.code === "weekly_work_minutes" && date >= rule.validFrom && (rule.validTo == null || date <= rule.validTo));
  if (matching.length === 0) return null;
  const top = Math.max(...matching.map((rule) => rule.priority));
  const chosen = matching.filter((rule) => rule.priority === top);
  if (chosen.length !== 1) return "conflict" as const;
  const rule = chosen[0];
  if (!rule) return "conflict" as const;
  const override = rule.overrides;
  const raw = override && typeof override === "object" && !Array.isArray(override) && Object.keys(override).length > 0 ? override : rule.parameters;
  const parsed = parseMeterParameters("weekly_work_minutes", raw, rule.name);
  if (!parsed.ok) return "conflict" as const;
  const parameters = parsed.parameters as { maxMinutes?: unknown; weekStartWeekday?: unknown };
  if (typeof parameters.maxMinutes !== "number" || typeof parameters.weekStartWeekday !== "number") return "conflict" as const;
  return { maxMinutes: parameters.maxMinutes, weekStartWeekday: parameters.weekStartWeekday };
}

function blocked(blocks: ScheduleBlock[], employeeId: string, date: string) {
  return blocks.some((block) => block.employeeId === employeeId && date >= block.startsOn && date <= block.endsOn);
}

export function compareAttendance(input: ComparableInput): OccurrenceDraft[] {
  const realized = input.realized;
  if (realized.punches.length === 0) {
    return [
      draft(
        null,
        null,
        null,
        "parameterization",
        "info",
        "attendance_window",
        "Não há marcação no período. Falta, atraso e hora extra real não foram gerados.",
      ),
    ];
  }

  const punchDates = realized.punches.map((punch) => localDate(punch.recordedAt, input.timeZone)).sort();
  const windowStart = punchDates[0] ?? input.periodStart;
  const windowEnd = punchDates[punchDates.length - 1] ?? input.periodEnd;
  const names = new Map(input.assignments.map((item) => [item.employeeId, item.employeeName]));
  const employeeIds = [...new Set([...input.assignments.map((item) => item.employeeId), ...realized.punches.map((item) => item.employeeId)])];
  const occurrences: OccurrenceDraft[] = [];
  let toleranceNoted = false;
  let ceilingNoted = false;

  for (const employeeId of employeeIds) {
    const name = names.get(employeeId) ?? "Funcionário";
    const ownPunches = realized.punches.filter((punch) => punch.employeeId === employeeId);
    const paired = pairApproved(ownPunches);
    if (!paired.ok) {
      occurrences.push(
        draft(employeeId, name, null, "parameterization", "info", "attendance_unpaired", "Há marcação sem o par correspondente. A hora realizada não foi fechada."),
      );
    }

    const dates = [...new Set(input.assignments.filter((item) => item.employeeId === employeeId).map((item) => localDate(item.startsAt, input.timeZone)))].sort();
    for (const date of dates) {
      if (date < input.periodStart || date > input.periodEnd || date < windowStart || date > windowEnd) continue;
      if (blocked(realized.blocks, employeeId, date)) continue;
      const dayPunches = ownPunches.filter((punch) => localDate(punch.recordedAt, input.timeZone) === date);
      const approved = dayPunches.filter((punch) => punch.approvalStatus === "aprovado");
      if (dayPunches.length === 0) {
        occurrences.push(draft(employeeId, name, date, "attendance", "attention", "attendance_absence", "A escala previa trabalho e não há marcação neste dia."));
        continue;
      }
      if (approved.length === 0) {
        occurrences.push(
          draft(employeeId, name, date, "parameterization", "info", "attendance_pending", "A marcação deste dia aguarda aprovação e não entrou como presença."),
        );
        continue;
      }
      if (realized.lateToleranceMinutes == null) {
        if (!toleranceNoted) {
          occurrences.push(
            draft(null, null, null, "parameterization", "info", "attendance_late", "A tolerância de atraso não foi informada. Nenhum atraso foi gerado."),
          );
          toleranceNoted = true;
        }
        continue;
      }
      const assignment = input.assignments
        .filter((item) => item.employeeId === employeeId && localDate(item.startsAt, input.timeZone) === date)
        .sort((left, right) => left.startsAt.localeCompare(right.startsAt))[0];
      const first = [...approved].sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))[0];
      if (!assignment || !first) continue;
      const limit = Temporal.Instant.from(assignment.startsAt).add({ minutes: realized.lateToleranceMinutes });
      if (Temporal.Instant.compare(Temporal.Instant.from(first.recordedAt), limit) > 0) {
        const lateMinutes = minutesBetween(assignment.startsAt, first.recordedAt);
        occurrences.push(
          draft(employeeId, name, date, "attendance", "attention", "attendance_late", "A primeira marcação aprovada passou da entrada prevista e da tolerância informada.", {
            lateMinutes,
            toleranceMinutes: realized.lateToleranceMinutes,
          }),
        );
      }
    }

    if (!paired.ok) continue;
    const weeks = new Map<string, number>();
    for (const interval of paired.intervals) {
      const date = localDate(interval.start, input.timeZone);
      if (date < input.periodStart || date > input.periodEnd) continue;
      const ceiling = weeklyCeiling(date, input.adoptions);
      const start = ceiling === "conflict" || ceiling == null ? weekStart(date, 0) : weekStart(date, ceiling.weekStartWeekday);
      weeks.set(start, (weeks.get(start) ?? 0) + interval.minutes);
    }
    let priced = false;
    let missing = false;
    for (const [start, minutes] of weeks) {
      const anchor = start < input.periodStart ? input.periodStart : start;
      const ceiling = weeklyCeiling(anchor, input.adoptions);
      const contract = input.contracts.find((item) => item.employeeId === employeeId && item.validFrom <= anchor && (item.validTo == null || item.validTo >= anchor));
      const limit = ceiling === "conflict" ? null : ceiling?.maxMinutes ?? contract?.weeklyMinutes ?? null;
      if (limit == null) {
        missing = true;
        continue;
      }
      priced = true;
      const extra = Math.max(minutes - limit, 0);
      if (extra > 0) {
        occurrences.push(
          draft(employeeId, name, anchor, "attendance", "attention", "attendance_overtime", "A hora realizada passou do teto semanal adotado ou da carga do contrato. Isto não é folha.", {
            overtimeMinutes: extra,
            ceilingMinutes: limit,
          }),
        );
      }
    }
    if (missing && !ceilingNoted) {
      occurrences.push(
        draft(
          null,
          null,
          null,
          "parameterization",
          "info",
          "attendance_overtime",
          priced
            ? "Parte da semana não tem teto adotado nem contrato. A hora extra real desse trecho não foi classificada."
            : "Não há teto semanal adotado nem contrato. A hora extra real não foi classificada.",
        ),
      );
      ceilingNoted = true;
    }
  }

  return occurrences;
}
