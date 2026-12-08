"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePasswordAction } from "@/modules/identity/application/actions";
import {
  idleActionState,
  passwordUpdateSchema,
  type PasswordUpdateInput,
} from "@/modules/identity/domain/schemas";

export function PasswordForm() {
  const [state, action, pending] = useActionState(updatePasswordAction, idleActionState);
  const form = useForm<PasswordUpdateInput>({
    resolver: zodResolver(passwordUpdateSchema),
    defaultValues: { password: "" },
  });

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) => {
        const data = new FormData();
        data.set("password", values.password);
        startTransition(() => {
          action(data);
        });
      })}
      noValidate
    >
      <div>
        <h2 className="text-xl font-semibold">Nova senha</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Defina uma senha com pelo menos 8 caracteres.
        </p>
      </div>
      {state.message ? (
        <p className="text-sm" role="status">
          {state.message}
        </p>
      ) : null}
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
      <Button type="submit" disabled={pending}>
        {pending ? "Salvando..." : "Salvar senha"}
      </Button>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-sm text-destructive">{message}</p>;
}
