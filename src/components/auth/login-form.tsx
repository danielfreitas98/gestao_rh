"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginAction } from "@/modules/identity/application/actions";
import {
  idleActionState,
  loginSchema,
  type LoginInput,
} from "@/modules/identity/domain/schemas";

export function LoginForm({ configured, notice }: { configured: boolean; notice?: string }) {
  const [state, action, pending] = useActionState(loginAction, idleActionState);
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) => {
        const data = new FormData();
        data.set("email", values.email);
        data.set("password", values.password);
        startTransition(() => {
          action(data);
        });
      })}
      noValidate
    >
      <div>
        <h2 className="text-xl font-semibold text-foreground">Entrar</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Use o e-mail da sua conta para acessar a gestão de jornadas.
        </p>
      </div>

      {!configured ? (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground">
          Defina SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY em .env.local. A chave
          SUPABASE_SECRET_KEY permanece só no servidor.
        </p>
      ) : null}
      {notice ? <p className="text-sm text-foreground">{notice}</p> : null}
      {state.message ? (
        <p className="text-sm text-foreground" role="status">
          {state.message}
        </p>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="email">E-mail</Label>
        <Input id="email" type="email" autoComplete="email" {...form.register("email")} />
        <FieldError message={form.formState.errors.email?.message ?? state.fieldErrors?.email?.[0]} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Senha</Label>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          {...form.register("password")}
        />
        <FieldError
          message={form.formState.errors.password?.message ?? state.fieldErrors?.password?.[0]}
        />
      </div>
      <Button type="submit" disabled={!configured || pending} className="w-full">
        {pending ? "Entrando..." : "Entrar"}
      </Button>
      <div className="flex justify-between text-sm">
        <Link className="text-foreground underline-offset-4 hover:underline" href="/recuperar-senha">
          Esqueci a senha
        </Link>
        <Link className="text-foreground underline-offset-4 hover:underline" href="/cadastro">
          Criar conta
        </Link>
      </div>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-sm text-destructive">{message}</p>;
}
