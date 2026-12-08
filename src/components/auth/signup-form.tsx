"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signUpAction } from "@/modules/identity/application/actions";
import {
  idleActionState,
  signUpSchema,
  type SignUpInput,
} from "@/modules/identity/domain/schemas";

export function SignUpForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState(signUpAction, idleActionState);
  const form = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: "", email: "", password: "" },
  });

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) => {
        const data = new FormData();
        data.set("fullName", values.fullName);
        data.set("email", values.email);
        data.set("password", values.password);
        startTransition(() => {
          action(data);
        });
      })}
      noValidate
    >
      <div>
        <h2 className="text-xl font-semibold">Criar conta</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A conta identifica quem acessa a plataforma. O cadastro da empresa vem na etapa seguinte.
        </p>
      </div>
      {!configured ? (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          Configure o Supabase antes de criar contas.
        </p>
      ) : null}
      {state.message ? (
        <p className="text-sm" role="status">
          {state.message}
        </p>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="fullName">Nome</Label>
        <Input id="fullName" autoComplete="name" {...form.register("fullName")} />
        <FieldError message={form.formState.errors.fullName?.message ?? state.fieldErrors?.fullName?.[0]} />
      </div>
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
          autoComplete="new-password"
          {...form.register("password")}
        />
        <FieldError
          message={form.formState.errors.password?.message ?? state.fieldErrors?.password?.[0]}
        />
      </div>
      <Button type="submit" disabled={!configured || pending} className="w-full">
        {pending ? "Criando..." : "Criar conta"}
      </Button>
      <Link className="block text-sm underline-offset-4 hover:underline" href="/login">
        Já tenho conta
      </Link>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-sm text-destructive">{message}</p>;
}
