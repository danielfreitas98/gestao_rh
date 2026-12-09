import type { AdoptedRule, AnalysisInput } from "@/modules/compliance/domain/engine";
import { legalMeterCodes, type LegalMeterCode } from "@/modules/compliance/domain/parameters";
import { addIsoDays, eachIsoDate, weekdayIndex } from "@/modules/schedules/domain/time";

export const previousPhaseEnd = "2026-12-15";
export const transitionStart = "2026-12-16";
export const transitionEnd = "2027-12-15";
export const finalPhaseStart = "2027-12-16";

const statuteMeters = legalMeterCodes.filter((code) => code !== "consecutive_work_days");

function rule(
  ruleVersionId: string,
  code: LegalMeterCode,
  name: string,
  legalBasis: string,
  validFrom: string,
  validTo: string | null,
  priority: number,
  severity: AdoptedRule["severity"],
  parameters: object,
): AdoptedRule {
  return {
    ruleVersionId,
    code,
    name,
    legalBasis,
    validFrom,
    validTo,
    priority,
    severity,
    parameters,
    overrides: {},
  };
}

export function statutoryAdoptions(): AdoptedRule[] {
  return [
    rule(
      "11111111-1111-4111-8111-000000000011",
      "daily_work_minutes",
      "Jornada diária",
      "CF art. 7º, XIII, na redação anterior à EC 141/2026, e CLT arts. 58 e 59: até 15/12/2026 a duração normal é de 8 horas. Até 2 horas extras dependem de acordo escrito. Acima de 10 horas, a jornada excede o art. 59.",
      "1943-05-01",
      previousPhaseEnd,
      100,
      "critical",
      { maxMinutes: 600, ordinaryMinutes: 480 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000024",
      "daily_work_minutes",
      "Jornada diária",
      "EC 141/2026, art. 7º, XIII, e liminar do STF nas ADIs 8041 e 8042: de 16/12/2026 a 15/12/2027 a distribuição ordinária vai até 8h24, sem adicional sobre esses 24 minutos. O que passa disso segue a hora extra do art. 59, até 2 horas além das 8h24.",
      transitionStart,
      transitionEnd,
      200,
      "critical",
      { maxMinutes: 624, ordinaryMinutes: 504 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000025",
      "daily_work_minutes",
      "Jornada diária",
      "EC 141/2026, art. 7º, XIII, e CLT art. 59: a partir de 16/12/2027 a duração normal é de 8 horas. Até 2 horas extras dependem de acordo escrito.",
      finalPhaseStart,
      null,
      200,
      "critical",
      { maxMinutes: 600, ordinaryMinutes: 480 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000012",
      "weekly_work_minutes",
      "Jornada semanal",
      "CF art. 7º, XIII, na redação anterior à EC 141/2026: até 15/12/2026 a duração normal é de 44 horas semanais. A semana começa no domingo.",
      "1943-05-01",
      previousPhaseEnd,
      100,
      "critical",
      { maxMinutes: 2640, weekStartWeekday: 0 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000021",
      "weekly_work_minutes",
      "Jornada semanal",
      "EC 141/2026 e Decreto nº 13.173/2026: de 16/12/2026 a 15/12/2027 a duração normal fica em 42 horas semanais. A semana começa no domingo.",
      transitionStart,
      transitionEnd,
      200,
      "critical",
      { maxMinutes: 2520, weekStartWeekday: 0 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000022",
      "weekly_work_minutes",
      "Jornada semanal",
      "EC 141/2026 e Decreto nº 13.173/2026: a partir de 16/12/2027 a duração normal fica em 40 horas semanais. A semana começa no domingo.",
      finalPhaseStart,
      null,
      200,
      "critical",
      { maxMinutes: 2400, weekStartWeekday: 0 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000013",
      "intra_shift_break",
      "Intervalo na jornada",
      "CLT art. 71: acima de 4 horas até 6 horas de trabalho, intervalo de 15 minutos. Acima de 6 horas, intervalo de 1 hora e no máximo 2 horas.",
      "1943-05-01",
      null,
      100,
      "critical",
      {
        minimumMinutes: 60,
        appliesFromMinutes: 360,
        appliesWhen: "above",
        measuredOn: "work",
        shortMinimumMinutes: 15,
        shortAppliesAboveMinutes: 240,
        maximumMinutes: 120,
      },
    ),
    rule(
      "11111111-1111-4111-8111-000000000014",
      "inter_shift_rest",
      "Descanso entre jornadas",
      "CLT art. 66: 11 horas de descanso entre jornadas.",
      "1943-05-01",
      null,
      100,
      "critical",
      { minimumMinutes: 660 },
    ),
    rule(
      "11111111-1111-4111-8111-000000000015",
      "weekly_rest",
      "Descanso semanal",
      "CLT art. 67: até 15/12/2026, 24 horas consecutivas de descanso semanal, de preferência no domingo.",
      "1943-05-01",
      previousPhaseEnd,
      100,
      "critical",
      { minimumHours: 24, weekStartWeekday: 0, minimumDays: 1, preferSunday: true },
    ),
    rule(
      "11111111-1111-4111-8111-000000000023",
      "weekly_rest",
      "Descanso semanal",
      "EC 141/2026, art. 7º, XV, e Portaria MTE nº 2.041/2026: a partir de 16/12/2026 são dois descansos de 24 horas, um deles de preferência no domingo.",
      transitionStart,
      null,
      200,
      "critical",
      { minimumHours: 24, weekStartWeekday: 0, minimumDays: 2, preferSunday: true },
    ),
    rule(
      "11111111-1111-4111-8111-000000000016",
      "sunday_work",
      "Trabalho no domingo",
      "CLT art. 67 e EC 141/2026, art. 7º, XV: o repouso prefere o domingo. Trabalho nesse dia fica para revisão.",
      "1943-05-01",
      null,
      100,
      "attention",
      { policy: "conditional" },
    ),
    rule(
      "11111111-1111-4111-8111-000000000017",
      "holiday_work",
      "Trabalho em feriado",
      "CLT art. 70 e Lei nº 605/1949: trabalho no feriado fica para revisão. Entram os feriados nacionais fixos e a Sexta-feira da Paixão.",
      "1943-05-01",
      null,
      100,
      "attention",
      { policy: "conditional" },
    ),
    rule(
      "11111111-1111-4111-8111-000000000018",
      "night_work_window",
      "Janela noturna",
      "CLT art. 73: janela urbana das 22 às 5 horas. A hora noturna de 52 min 30 s entra na jornada diária e na semanal. O adicional noturno não é calculado nesta leitura.",
      "1943-05-01",
      null,
      100,
      "attention",
      { startMinute: 1320, endMinute: 300, flagAboveMinutes: 0, countsReducedHour: true },
    ),
  ];
}

export function withStatute(input: AnalysisInput): AnalysisInput {
  const national = nationalHolidayDates(input.periodStart, input.periodEnd).filter(
    (date) => !input.holidays.some((item) => item.date === date && item.establishmentId == null),
  );
  return {
    ...input,
    adoptions: statutoryAdoptions(),
    holidays: [...input.holidays, ...national.map((date) => ({ date, establishmentId: null }))],
    meters: statuteMeters,
  };
}

export function phaseWindow(today: string) {
  if (today <= previousPhaseEnd) {
    return { start: today, end: previousPhaseEnd, label: "Até 15/12/2026: 8 horas, 44 horas semanais e um descanso de 24 horas." };
  }
  if (today <= transitionEnd) {
    const end = addIsoDays(today, 27);
    return {
      start: today,
      end: end < transitionEnd ? end : transitionEnd,
      label: "De 16/12/2026 a 15/12/2027: até 8h24, 42 horas semanais e dois descansos de 24 horas.",
    };
  }
  return {
    start: today,
    end: addIsoDays(today, 27),
    label: "A partir de 16/12/2027: 8 horas, 40 horas semanais e dois descansos de 24 horas.",
  };
}

export function phaseBoundary(start: string, end: string) {
  const dates = eachIsoDate(start, end);
  const phases = new Set(dates.map(phaseOf));
  return phases.size > 1;
}

function phaseOf(date: string) {
  if (date <= previousPhaseEnd) return "previous";
  if (date <= transitionEnd) return "transition";
  return "final";
}

const fixedHolidays = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-25"];

export function nationalHolidayDates(start: string, end: string) {
  const dates = new Set<string>();
  const startYear = Number(start.slice(0, 4));
  const endYear = Number(end.slice(0, 4));
  for (let year = startYear; year <= endYear; year += 1) {
    for (const monthDay of fixedHolidays) {
      const date = `${year}-${monthDay}`;
      if (date >= start && date <= end) dates.add(date);
    }
    const friday = goodFriday(year);
    if (friday >= start && friday <= end) dates.add(friday);
  }
  return [...dates].sort();
}

function goodFriday(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return addIsoDays(easter, -2);
}

export function fullWeeks(start: string, end: string) {
  return weekdayIndex(start) === 0 && weekdayIndex(end) === 6;
}
