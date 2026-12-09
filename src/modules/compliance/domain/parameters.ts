import { z } from "zod";

export const legalMeterCodes = [
  "daily_work_minutes",
  "weekly_work_minutes",
  "intra_shift_break",
  "inter_shift_rest",
  "weekly_rest",
  "sunday_work",
  "holiday_work",
  "night_work_window",
  "consecutive_work_days",
] as const;

export type LegalMeterCode = (typeof legalMeterCodes)[number];

export const meterLabels: Record<
  LegalMeterCode | "schedule_overlap" | "contract_weekly_divergence" | "attendance_late" | "attendance_absence" | "attendance_overtime" | "attendance_pending" | "attendance_unpaired" | "attendance_window",
  string
> = {
  daily_work_minutes: "Jornada diária",
  weekly_work_minutes: "Jornada semanal",
  intra_shift_break: "Intervalo na jornada",
  inter_shift_rest: "Descanso entre jornadas",
  weekly_rest: "Descanso semanal",
  sunday_work: "Trabalho no domingo",
  holiday_work: "Trabalho em feriado",
  night_work_window: "Janela noturna",
  consecutive_work_days: "Dias seguidos de trabalho",
  schedule_overlap: "Sobreposição de alocação",
  contract_weekly_divergence: "Divergência do contrato",
  attendance_late: "Atraso",
  attendance_absence: "Falta",
  attendance_overtime: "Hora extra realizada",
  attendance_pending: "Marcação pendente",
  attendance_unpaired: "Marcação sem par",
  attendance_window: "Período sem marcação",
};

const policy = z.enum(["allowed", "conditional", "forbidden"]);
const weekday = z.number().int().min(0).max(6);
const threshold = z.enum(["at_least", "above"]);
const breakBasis = z.enum(["presence", "work"]);

const schemas = {
  daily_work_minutes: z
    .object({
      maxMinutes: z.number().int().positive().max(1440),
      ordinaryMinutes: z.number().int().positive().max(1440).optional(),
    })
    .refine((value) => value.ordinaryMinutes == null || value.ordinaryMinutes <= value.maxMinutes),
  weekly_work_minutes: z.object({
    maxMinutes: z.number().int().positive().max(10080),
    weekStartWeekday: weekday,
  }),
  intra_shift_break: z.object({
    minimumMinutes: z.number().int().min(0).max(720),
    appliesFromMinutes: z.number().int().positive().max(1440),
    appliesWhen: threshold.optional(),
    measuredOn: breakBasis.optional(),
    shortMinimumMinutes: z.number().int().min(0).max(720).optional(),
    shortAppliesAboveMinutes: z.number().int().min(0).max(1440).optional(),
    maximumMinutes: z.number().int().positive().max(720).optional(),
  }),
  inter_shift_rest: z.object({ minimumMinutes: z.number().int().positive().max(2880) }),
  weekly_rest: z.object({
    minimumHours: z.number().int().positive().max(168),
    weekStartWeekday: weekday,
    minimumDays: z.number().int().min(1).max(7).optional(),
    preferSunday: z.boolean().optional(),
  }),
  sunday_work: z.object({ policy }),
  holiday_work: z.object({ policy }),
  night_work_window: z
    .object({
      startMinute: z.number().int().min(0).max(1439),
      endMinute: z.number().int().min(0).max(1439),
      flagAboveMinutes: z.number().int().min(0).max(1440),
      countsReducedHour: z.boolean().optional(),
    })
    .refine((value) => value.startMinute !== value.endMinute),
  consecutive_work_days: z.object({ maxDays: z.number().int().positive().max(31) }),
} satisfies Record<LegalMeterCode, z.ZodType>;

export type MeterParameters = {
  [Code in LegalMeterCode]: z.infer<(typeof schemas)[Code]>;
};

export function parseMeterParameters<Code extends LegalMeterCode>(code: Code, value: unknown, label: string) {
  const parsed = schemas[code].safeParse(value);
  if (!parsed.success) {
    return { ok: false as const, message: `O parâmetro da regra ${label} não passou na validação. Nenhuma ocorrência foi gravada.` };
  }
  return { ok: true as const, parameters: parsed.data };
}

export function meterName(code: string) {
  return meterLabels[code as keyof typeof meterLabels] ?? code;
}

export function isLegalMeterCode(value: string): value is LegalMeterCode {
  return (legalMeterCodes as readonly string[]).includes(value);
}
