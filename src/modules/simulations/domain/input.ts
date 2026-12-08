import { z } from "zod";

export type SimulationShift = {
  key: string;
  name: string;
  startMinute: number;
  endMinute: number;
  breakMinutes: number | null;
  headcount: number;
  people: string[];
};

export const simulationRequestSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do cenário.").max(160),
  hourlyReais: z.string().trim().min(1, "Informe o valor da hora."),
  overtimePercent: z.number().int().min(0, "O percentual mínimo é 0.").max(300, "O percentual máximo é 300."),
  shifts: z
    .array(
      z.object({
        key: z.string().min(1),
        startMinute: z.number().int(),
        endMinute: z.number().int(),
        breakMinutes: z.number().int().min(0).nullable(),
        headcount: z.number().int().min(0).max(30),
      }),
    )
    .min(1),
  hires: z
    .array(
      z.object({
        name: z.string().trim().min(2, "Informe o nome da contratação.").max(80),
        shiftKey: z.string().min(1),
      }),
    )
    .max(10),
});

export function parseCents(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
