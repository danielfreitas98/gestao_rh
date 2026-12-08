import { z } from "zod";

const shiftSchema = z.object({
  key: z.string(),
  name: z.string(),
  startMinute: z.number(),
  endMinute: z.number(),
  breakMinutes: z.number().int().min(0).nullable().optional(),
});

const stepSchema = z.object({
  kind: z.enum(["work", "off", "dsr"]),
  shiftKey: z.string().nullable(),
});

export const schedulePatternSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("weekly_5x2"), shift: shiftSchema }),
  z.object({ type: z.literal("shift_12x36"), shift: shiftSchema }),
  z.object({
    type: z.literal("fixed_shift"),
    shift: shiftSchema,
    weekdays: z.array(z.number()),
    dsrWeekday: z.number().nullable(),
  }),
  z.object({
    type: z.literal("custom_cycle"),
    mode: z.enum(["cycle", "week"]),
    shifts: z.array(shiftSchema),
    steps: z.array(stepSchema),
  }),
]);

export const scheduleDraftSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da escala.").max(160),
  establishmentId: z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Escolha o estabelecimento."),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe o início."),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe o fim."),
  minimumRestMinutes: z.number().int().min(60, "O mínimo é 60 minutos.").max(2880, "O máximo é 48 horas."),
});
