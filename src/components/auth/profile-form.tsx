"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateProfileAction } from "@/modules/identity/application/actions";
import {
  idleActionState,
  profileSchema,
  type ProfileInput,
} from "@/modules/identity/domain/schemas";

export function ProfileForm({ fullName, email }: { fullName: string; email: string }) {
  const [state, action, pending] = useActionState(updateProfileAction, idleActionState);
  const form = useForm<ProfileInput>({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName },
  });

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) => {
        const data = new FormData();
        data.set("fullName", values.fullName);
        startTransition(() => {
          action(data);
        });
      })}
      noValidate
    >
      {state.message ? (
        <p className="text-sm" role="status">
          {state.message}
        </p>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="fullName">Nome</Label>
        <Input id="fullName" autoComplete="name" {...form.register("fullName")} />
        <FieldError
          message={form.formState.errors.fullName?.message ?? state.fieldErrors?.fullName?.[0]}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">E-mail</Label>
        <Input id="email" value={email} readOnly />
        <p className="text-xs text-muted-foreground">
          O e-mail permanece no serviço de autenticação e não é copiado para a ficha.
        </p>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Salvando..." : "Salvar nome"}
      </Button>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-sm text-destructive">{message}</p>;
}
