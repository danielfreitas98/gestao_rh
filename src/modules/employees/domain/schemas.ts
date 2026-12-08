import { z } from "zod";
import { onlyDigits } from "@/lib/forms/state";

const hours = (max: number, label: string) =>
  z.string().trim().superRefine((value, context) => {
    const text = value.replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(text)) {
      context.addIssue({ code: "custom", message: `Informe ${label} em horas.` });
      return;
    }
    const parsed = Number(text);
    if (parsed < 0 || parsed > max) {
      context.addIssue({ code: "custom", message: `Informe ${label} entre 0 e ${max} horas.` });
    }
  });

export const employeeFormSchema = z
  .object({
    registration: z.string().trim().min(1, "Informe a matrícula.").max(40),
    name: z.string().trim().min(2, "Informe o nome.").max(200),
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a admissão."),
    jobTitle: z.string().trim().max(120),
    jobFunction: z.string().trim().max(120),
    establishmentId: z.string(),
    departmentId: z.string(),
    categoryId: z.string(),
    status: z.enum(["active", "leave", "terminated"]),
    contractType: z.string().trim().max(80),
    regime: z.string().trim().max(80),
    weeklyHours: z.string().trim(),
    dailyHours: z.string().trim(),
    cpf: z.string().trim(),
    unionId: z.string(),
    newUnionName: z.string().trim().max(160),
    unionValidFrom: z.string().trim(),
    unionValidTo: z.string().trim(),
  })
  .superRefine((value, context) => {
    const cpf = onlyDigits(value.cpf);
    if (cpf.length > 0 && !/^\d{11}$/.test(cpf)) {
      context.addIssue({ code: "custom", path: ["cpf"], message: "O CPF precisa ter 11 dígitos." });
    }

    const contractTouched =
      value.contractType.length > 0 ||
      value.regime.length > 0 ||
      value.weeklyHours.length > 0 ||
      value.dailyHours.length > 0;
    if (contractTouched) {
      if (value.contractType.length < 1) {
        context.addIssue({ code: "custom", path: ["contractType"], message: "Informe o tipo de contrato." });
      }
      if (value.regime.length < 1) {
        context.addIssue({ code: "custom", path: ["regime"], message: "Informe o regime." });
      }
      const weekly = hours(60, "a carga semanal").safeParse(value.weeklyHours);
      const daily = hours(24, "a jornada diária").safeParse(value.dailyHours);
      for (const issue of weekly.error?.issues ?? []) {
        context.addIssue({ ...issue, path: ["weeklyHours"] });
      }
      for (const issue of daily.error?.issues ?? []) {
        context.addIssue({ ...issue, path: ["dailyHours"] });
      }
    }

    const unionTouched = Boolean(value.unionId) || value.newUnionName.length > 0;
    if (unionTouched && !/^\d{4}-\d{2}-\d{2}$/.test(value.unionValidFrom)) {
      context.addIssue({
        code: "custom",
        path: ["unionValidFrom"],
        message: "Informe o início da filiação.",
      });
    }
    if (value.unionValidTo.length > 0 && value.unionValidFrom.length > 0 && value.unionValidTo < value.unionValidFrom) {
      context.addIssue({
        code: "custom",
        path: ["unionValidTo"],
        message: "O fim da filiação não pode ser anterior ao início.",
      });
    }
  });

export function hoursToMinutes(value: string) {
  return Math.round(Number(value.trim().replace(",", ".")) * 60);
}

export type EmployeeListItem = {
  id: string;
  registration: string;
  name: string;
  hireDate: string;
  jobTitle: string | null;
  status: "active" | "leave" | "terminated";
  departmentName: string | null;
};

export const employeeStatusLabels = {
  active: "Ativo",
  leave: "Afastado",
  terminated: "Desligado",
} as const;
