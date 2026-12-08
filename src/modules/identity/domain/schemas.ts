import { z } from "zod";

export const loginSchema = z.object({
  email: z.email("Informe um e-mail válido."),
  password: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres."),
});

export const signUpSchema = loginSchema.extend({
  fullName: z
    .string()
    .trim()
    .min(2, "Informe o nome.")
    .max(160, "O nome pode ter no máximo 160 caracteres."),
});

export const recoverySchema = z.object({
  email: z.email("Informe um e-mail válido."),
});

export const passwordUpdateSchema = z.object({
  password: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres."),
});

export const profileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Informe o nome.")
    .max(160, "O nome pode ter no máximo 160 caracteres."),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type RecoveryInput = z.infer<typeof recoverySchema>;
export type PasswordUpdateInput = z.infer<typeof passwordUpdateSchema>;
export type ProfileInput = z.infer<typeof profileSchema>;

export type ActionState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string[]>;
};

export const idleActionState: ActionState = { status: "idle" };

export function fieldErrorsFrom(error: z.ZodError) {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key !== "string") continue;
    fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
  }
  return fieldErrors;
}

export function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}
