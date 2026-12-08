import {
  eachIsoDate,
  isIsoDate,
  isoDaySpan,
  shiftDurationMinutes,
  weekdayIndex,
} from "@/modules/schedules/domain/time";

export const schedulePatterns = ["weekly_5x2", "shift_12x36", "fixed_shift", "custom_cycle"] as const;

export type SchedulePatternName = (typeof schedulePatterns)[number];

export const patternLabels: Record<SchedulePatternName, string> = {
  weekly_5x2: "5x2",
  shift_12x36: "12x36",
  fixed_shift: "Turno fixo",
  custom_cycle: "Ciclo personalizado",
};

export const weekdayLabels = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

export type DayKind = "work" | "off" | "dsr";

export type ShiftDraft = {
  key: string;
  name: string;
  startMinute: number;
  endMinute: number;
  breakMinutes?: number | null;
};

export type CycleStep = {
  kind: DayKind;
  shiftKey: string | null;
};

export type SchedulePattern =
  | { type: "weekly_5x2"; shift: ShiftDraft }
  | { type: "shift_12x36"; shift: ShiftDraft }
  | { type: "fixed_shift"; shift: ShiftDraft; weekdays: number[]; dsrWeekday: number | null }
  | { type: "custom_cycle"; mode: "cycle" | "week"; shifts: ShiftDraft[]; steps: CycleStep[] };

export type CustomPattern = Extract<SchedulePattern, { type: "custom_cycle" }>;

export type GeneratedDay = {
  workDate: string;
  kind: DayKind;
  shiftKey: string | null;
};

export type GeneratedSchedule = {
  pattern: SchedulePatternName;
  shifts: ShiftDraft[];
  days: GeneratedDay[];
  snapshot: SchedulePattern;
};

export type GeneratedResult = { ok: true; value: GeneratedSchedule } | { ok: false; message: string };

const maxPeriodDays = 366;
const maxSteps = 42;

export function presetSixByOneWeek(shift?: ShiftDraft): CustomPattern {
  const workShift = shift ?? { key: "turno", name: "Jornada", startMinute: 8 * 60, endMinute: 17 * 60 };
  return {
    type: "custom_cycle",
    mode: "week",
    shifts: [workShift],
    steps: [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
      weekday === 0
        ? { kind: "dsr", shiftKey: null }
        : { kind: "work", shiftKey: workShift.key },
    ),
  };
}

export function presetSixByOneCycle(shift?: ShiftDraft): CustomPattern {
  const workShift = shift ?? { key: "turno", name: "Jornada", startMinute: 8 * 60, endMinute: 17 * 60 };
  return {
    type: "custom_cycle",
    mode: "cycle",
    shifts: [workShift],
    steps: [
      ...Array.from({ length: 6 }, () => ({ kind: "work" as const, shiftKey: workShift.key })),
      { kind: "dsr", shiftKey: null },
    ],
  };
}

export function presetFourByThree(shift?: ShiftDraft): CustomPattern {
  const workShift = shift ?? { key: "turno", name: "Jornada", startMinute: 6 * 60, endMinute: 18 * 60 };
  return {
    type: "custom_cycle",
    mode: "cycle",
    shifts: [workShift],
    steps: [
      ...Array.from({ length: 4 }, () => ({ kind: "work" as const, shiftKey: workShift.key })),
      { kind: "off", shiftKey: null },
      { kind: "off", shiftKey: null },
      { kind: "dsr", shiftKey: null },
    ],
  };
}

export function presetRotating(): CustomPattern {
  const shifts: ShiftDraft[] = [
    { key: "manha", name: "Manhã", startMinute: 6 * 60, endMinute: 14 * 60 },
    { key: "tarde", name: "Tarde", startMinute: 14 * 60, endMinute: 22 * 60 },
    { key: "noite", name: "Noite", startMinute: 22 * 60, endMinute: 6 * 60 },
  ];
  const block = (key: string, days: number): CycleStep[] =>
    Array.from({ length: days }, () => ({ kind: "work", shiftKey: key }));
  return {
    type: "custom_cycle",
    mode: "cycle",
    shifts,
    steps: [
      ...block("manha", 4),
      { kind: "off", shiftKey: null },
      ...block("tarde", 4),
      { kind: "off", shiftKey: null },
      ...block("noite", 4),
      { kind: "off", shiftKey: null },
      { kind: "dsr", shiftKey: null },
    ],
  };
}

export function generateScheduleDays(
  pattern: SchedulePattern,
  periodStart: string,
  periodEnd: string,
): GeneratedResult {
  if (!isIsoDate(periodStart) || !isIsoDate(periodEnd)) {
    return { ok: false, message: "Informe o início e o fim do período." };
  }
  const span = isoDaySpan(periodStart, periodEnd);
  if (span < 0 || span > maxPeriodDays - 1) {
    return { ok: false, message: "O período da escala precisa ter entre 1 e 366 dias." };
  }

  const shifts = shiftsOf(pattern);
  const shiftError = validateShifts(shifts);
  if (shiftError) return { ok: false, message: shiftError };

  const steps = expandPattern(pattern, shifts);
  if (!steps.ok) return steps;

  const dates = eachIsoDate(periodStart, periodEnd);
  const days = dates.map((workDate) => {
    const step = stepForDate(pattern, steps.steps, periodStart, workDate);
    return {
      workDate,
      kind: step.kind,
      shiftKey: step.kind === "work" ? step.shiftKey : null,
    };
  });

  if (!days.some((day) => day.kind === "work")) {
    return { ok: false, message: "O período escolhido não tem dia de trabalho." };
  }

  return {
    ok: true,
    value: {
      pattern: pattern.type,
      shifts,
      days,
      snapshot: pattern,
    },
  };
}

function shiftsOf(pattern: SchedulePattern) {
  return pattern.type === "custom_cycle" ? pattern.shifts : [pattern.shift];
}

function validateShifts(shifts: ShiftDraft[]) {
  if (shifts.length < 1 || shifts.length > 8) return "Informe os turnos do ciclo.";
  const keys = new Set<string>();
  for (const shift of shifts) {
    if (!/^[a-z0-9_-]{1,40}$/.test(shift.key) || keys.has(shift.key)) return "Há turno repetido no ciclo.";
    keys.add(shift.key);
    if (shift.name.trim().length < 2 || shift.name.trim().length > 80) return "Informe o nome do turno.";
    if (!Number.isInteger(shift.startMinute) || !Number.isInteger(shift.endMinute)) return "O horário do turno é inválido.";
    if (shift.startMinute < 0 || shift.startMinute > 1439 || shift.endMinute < 0 || shift.endMinute > 1439) {
      return "O horário do turno é inválido.";
    }
    const duration = shiftDurationMinutes(shift.startMinute, shift.endMinute);
    if (duration === 0) return "O turno precisa de duração.";
    if (shift.breakMinutes != null) {
      if (!Number.isInteger(shift.breakMinutes) || shift.breakMinutes < 0 || shift.breakMinutes >= duration) {
        return "O intervalo precisa ser menor que a jornada.";
      }
    }
  }
  return null;
}

function expandPattern(
  pattern: SchedulePattern,
  shifts: ShiftDraft[],
): { ok: true; steps: CycleStep[] } | { ok: false; message: string } {
  const known = new Set(shifts.map((shift) => shift.key));

  if (pattern.type === "weekly_5x2") {
    return {
      ok: true,
      steps: [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
        if (weekday === 0) return { kind: "dsr", shiftKey: null };
        if (weekday === 6) return { kind: "off", shiftKey: null };
        return { kind: "work", shiftKey: pattern.shift.key };
      }),
    };
  }

  if (pattern.type === "shift_12x36") {
    return {
      ok: true,
      steps: [
        { kind: "work", shiftKey: pattern.shift.key },
        { kind: "off", shiftKey: null },
      ],
    };
  }

  if (pattern.type === "fixed_shift") {
    const weekdays = [...new Set(pattern.weekdays)];
    if (weekdays.length < 1 || weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
      return { ok: false, message: "Escolha ao menos um dia de trabalho." };
    }
    if (pattern.dsrWeekday != null && weekdays.includes(pattern.dsrWeekday)) {
      return { ok: false, message: "O DSR não pode cair num dia de trabalho." };
    }
    if (pattern.dsrWeekday != null && (pattern.dsrWeekday < 0 || pattern.dsrWeekday > 6)) {
      return { ok: false, message: "O DSR não pode cair num dia de trabalho." };
    }
    return {
      ok: true,
      steps: [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
        if (weekdays.includes(weekday)) return { kind: "work" as const, shiftKey: pattern.shift.key };
        if (pattern.dsrWeekday === weekday) return { kind: "dsr" as const, shiftKey: null };
        return { kind: "off" as const, shiftKey: null };
      }),
    };
  }

  if (pattern.mode === "week" && pattern.steps.length !== 7) {
    return { ok: false, message: "A semana do ciclo precisa ter sete dias." };
  }
  if (pattern.mode === "cycle" && (pattern.steps.length < 1 || pattern.steps.length > maxSteps)) {
    return { ok: false, message: "O ciclo precisa ter entre 1 e 42 etapas." };
  }

  for (const step of pattern.steps) {
    if (step.kind === "work") {
      if (!step.shiftKey || !known.has(step.shiftKey)) return { ok: false, message: "Cada etapa de trabalho precisa de um turno." };
    } else if (step.shiftKey) {
      return { ok: false, message: "Folga e DSR não recebem turno." };
    }
  }
  if (!pattern.steps.some((step) => step.kind === "work")) {
    return { ok: false, message: "Escolha ao menos um dia de trabalho." };
  }
  return { ok: true, steps: pattern.steps };
}

function stepForDate(pattern: SchedulePattern, steps: CycleStep[], periodStart: string, workDate: string) {
  if (pattern.type === "custom_cycle" && pattern.mode === "cycle") {
    return steps[isoDaySpan(periodStart, workDate) % steps.length];
  }
  if (pattern.type === "shift_12x36") {
    return steps[isoDaySpan(periodStart, workDate) % 2];
  }
  return steps[weekdayIndex(workDate)];
}
