"use server";

import { redirect } from "next/navigation";
import { getAppUrl, SupabaseConfigError } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { homeForSession } from "@/modules/companies/data/home";
import {
  fieldErrorsFrom,
  loginSchema,
  passwordUpdateSchema,
  profileSchema,
  readText,
  recoverySchema,
  signUpSchema,
  type ActionState,
} from "@/modules/identity/domain/schemas";

const genericFailure = "Não foi possível concluir a operação.";
const configurationFailure = "A autenticação ainda não está configurada neste ambiente.";

function failure(error: unknown): ActionState {
  if (error instanceof SupabaseConfigError) {
    return { status: "error", message: configurationFailure };
  }
  return { status: "error", message: genericFailure };
}

export async function loginAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: readText(formData, "email"),
    password: readText(formData, "password"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revise os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  let supabase: Awaited<ReturnType<typeof createClient>> | null = null;
  try {
    supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) {
      return {
        status: "error",
        message: "Não foi possível entrar. Confira o e-mail e a senha.",
      };
    }
  } catch (error) {
    return failure(error);
  }

  if (!supabase) return { status: "error", message: genericFailure };
  redirect(await homeForSession(readText(formData, "next") || null, supabase));
}

export async function signUpAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse({
    fullName: readText(formData, "fullName"),
    email: readText(formData, "email"),
    password: readText(formData, "password"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revise os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const appUrl = getAppUrl();
  if (!appUrl) return { status: "error", message: configurationFailure };

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        emailRedirectTo: `${appUrl}/auth/callback?next=/dashboard`,
        data: { full_name: parsed.data.fullName },
      },
    });

    if (error) {
      return {
        status: "error",
        message: "Não foi possível criar a conta. Se ela já existir, recupere a senha.",
      };
    }
  } catch (error) {
    return failure(error);
  }

  return {
    status: "success",
    message: "Se o e-mail puder ser usado, enviaremos a confirmação da conta.",
  };
}

export async function recoverPasswordAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = recoverySchema.safeParse({
    email: readText(formData, "email"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revise os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const appUrl = getAppUrl();
  if (!appUrl) return { status: "error", message: configurationFailure };

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${appUrl}/auth/callback?next=/atualizar-senha`,
    });
    if (error) return { status: "error", message: genericFailure };
  } catch (error) {
    return failure(error);
  }

  return {
    status: "success",
    message: "Se o e-mail puder ser usado, enviaremos o link para definir outra senha.",
  };
}

export async function updatePasswordAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = passwordUpdateSchema.safeParse({
    password: readText(formData, "password"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revise os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  try {
    const supabase = await createClient();
    const { data, error: userError } = await supabase.auth.getUser();
    if (userError || !data.user) redirect("/login");

    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) return { status: "error", message: genericFailure };
  } catch (error) {
    return failure(error);
  }

  redirect("/dashboard");
}

export async function updateProfileAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = profileSchema.safeParse({
    fullName: readText(formData, "fullName"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revise os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  try {
    const supabase = await createClient();
    const { data, error: userError } = await supabase.auth.getUser();
    if (userError || !data.user) redirect("/login");

    const { error: profileError } = await supabase
      .from("profiles")
      .update({ full_name: parsed.data.fullName })
      .eq("id", data.user.id);

    if (profileError) {
      if (profileError.code === "42P01" || profileError.code === "PGRST205") {
        return {
          status: "error",
          message: "A tabela de perfil ainda não foi aplicada no banco.",
        };
      }
      return { status: "error", message: genericFailure };
    }

    const { error: metadataError } = await supabase.auth.updateUser({
      data: { full_name: parsed.data.fullName },
    });
    if (metadataError) return { status: "error", message: genericFailure };
  } catch (error) {
    return failure(error);
  }

  return { status: "success", message: "Nome atualizado." };
}

export async function signOutAction() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    redirect("/login");
  }
  redirect("/login");
}
