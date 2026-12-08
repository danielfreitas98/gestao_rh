"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { recoverPasswordAction } from "@/modules/identity/application/actions";
import {
  idleActionState,
  recoverySchema,
  type RecoveryInput,
} from "@/modules/identity/domain/schemas";

export function RecoveryForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState(recoverPasswordAction, idleActionState);
  const form = useForm<RecoveryInput>({
    resolver: zodResolver(recoverySchema),
    defaultValues: { email: "" },
  });

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) => {
        const data = new FormData();
        data.set("email", values.email);
        startTransition(() => {
          action(data);
        });
      })}
      noValidate
    >
      <div>
        <h2 className="text-xl font-semibold">Recuperar senha</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Enviaremos um link se o e-mail puder receber a mensagem.
        </p>
      </div>
      {state.message ? (
        <p className="text-sm" role="status">
          {state.message}
        </p>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="email">E-mail</Label>
        <Input id="email" type="email" autoComplete="email" {...form.register("email")} />
        <FieldError message={form.formState.errors.email?.message ?? state.fieldErrors?.email?.[0]} />
      </div>
      <Button type="submit" disabled={!configured || pending} className="w-full">
        {pending ? "Enviando..." : "Enviar link"}
      </Button>
      <Link className="block text-sm underline-offset-4 hover:underline" href="/login">
        Voltar ao login
      </Link>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-sm text-destructive">{message}</p>;
}
