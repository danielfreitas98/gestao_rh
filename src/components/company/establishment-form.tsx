"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { saveEstablishmentAction } from "@/modules/companies/application/actions";
import {
  brazilTimezones,
  establishmentSchema,
  type EstablishmentInput,
} from "@/modules/companies/domain/schemas";

export function EstablishmentForm({
  establishmentId,
  values,
}: {
  establishmentId?: string;
  values: EstablishmentInput;
}) {
  const [state, action, pending] = useActionState(saveEstablishmentAction, idleFormState);
  const form = useForm<EstablishmentInput>({
    resolver: zodResolver(establishmentSchema),
    defaultValues: values,
  });

  useEffect(() => {
    if (state.status === "success" && !establishmentId) form.reset(values);
  }, [establishmentId, form, state.status, values]);

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      noValidate
      onSubmit={form.handleSubmit((input) => {
        const data = new FormData();
        if (establishmentId) data.set("establishmentId", establishmentId);
        for (const [key, value] of Object.entries(input)) data.set(key, value ?? "");
        startTransition(() => action(data));
      })}
    >
      <div className="md:col-span-2">
        <FormMessage message={state.message} />
      </div>
      <Field id="establishment-name" label="Nome" error={form.formState.errors.name?.message ?? state.fieldErrors?.name?.[0]}>
        <Input id="establishment-name" {...form.register("name")} />
      </Field>
      <Field id="establishment-cnpj" label="CNPJ" error={form.formState.errors.cnpj?.message ?? state.fieldErrors?.cnpj?.[0]}>
        <Input id="establishment-cnpj" inputMode="numeric" {...form.register("cnpj")} />
      </Field>
      <Field id="establishment-city" label="Cidade" error={state.fieldErrors?.city?.[0]}>
        <Input id="establishment-city" {...form.register("city")} />
      </Field>
      <Field id="establishment-state" label="UF" error={form.formState.errors.state?.message ?? state.fieldErrors?.state?.[0]}>
        <Input id="establishment-state" maxLength={2} {...form.register("state")} />
      </Field>
      <Field id="establishment-timezone" label="Fuso horário" error={form.formState.errors.timezone?.message ?? state.fieldErrors?.timezone?.[0]}>
        <Select id="establishment-timezone" {...form.register("timezone")}>
          {brazilTimezones.map((timezone) => (
            <option key={timezone} value={timezone}>
              {timezone}
            </option>
          ))}
        </Select>
      </Field>
      <div className="md:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : establishmentId ? "Salvar estabelecimento" : "Adicionar estabelecimento"}
        </Button>
      </div>
    </form>
  );
}
