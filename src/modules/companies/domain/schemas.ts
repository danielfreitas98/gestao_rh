import { z } from "zod";
import { onlyDigits } from "@/lib/forms/state";

const optionalText = (max: number) => z.string().trim().max(max);

export const brazilTimezones = [
  "America/Sao_Paulo",
  "America/Bahia",
  "America/Fortaleza",
  "America/Recife",
  "America/Belem",
  "America/Manaus",
  "America/Cuiaba",
  "America/Porto_Velho",
  "America/Boa_Vista",
  "America/Rio_Branco",
  "America/Noronha",
] as const;

export const organizationSchema = z.object({
  legalName: z.string().trim().min(2, "Informe a razão social.").max(200),
  tradeName: optionalText(200),
  cnpj: z
    .string()
    .trim()
    .refine((value) => /^\d{14}$/.test(onlyDigits(value)), "O CNPJ precisa ter 14 dígitos."),
  cnae: optionalText(20),
  street: optionalText(160),
  streetNumber: optionalText(20),
  district: optionalText(80),
  city: optionalText(80),
  state: z
    .string()
    .trim()
    .refine((value) => value.length === 0 || value.length === 2, "A UF tem 2 letras."),
  postalCode: z
    .string()
    .trim()
    .refine((value) => {
      const digits = onlyDigits(value);
      return digits.length === 0 || digits.length === 8;
    }, "O CEP precisa ter 8 dígitos."),
});

export const establishmentSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do estabelecimento.").max(160),
  cnpj: z
    .string()
    .trim()
    .refine((value) => {
      const digits = onlyDigits(value);
      return digits.length === 0 || /^\d{14}$/.test(digits);
    }, "O CNPJ precisa ter 14 dígitos."),
  city: optionalText(80),
  state: z
    .string()
    .trim()
    .refine((value) => value.length === 0 || value.length === 2, "A UF tem 2 letras."),
  timezone: z.enum(brazilTimezones, { error: "Escolha o fuso horário." }),
});

export const departmentSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do departamento.").max(160),
  establishmentId: z.string(),
});

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Informe a categoria.").max(160),
});

export type OrganizationInput = z.input<typeof organizationSchema>;
export type EstablishmentInput = z.input<typeof establishmentSchema>;
export type DepartmentInput = z.input<typeof departmentSchema>;
export type CategoryInput = z.input<typeof categorySchema>;
