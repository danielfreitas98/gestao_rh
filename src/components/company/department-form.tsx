"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { saveDepartmentAction } from "@/modules/companies/application/actions";
import { departmentSchema, type DepartmentInput } from "@/modules/companies/domain/schemas";

export function DepartmentForm({
  departmentId,
  values,
  establishments,
}: {
  departmentId?: string;
  values: DepartmentInput;
  establishments: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(saveDepartmentAction, idleFormState);
  const form = useForm<DepartmentInput>({
    resolver: zodResolver(departmentSchema),
    defaultValues: values,
  });

  useEffect(() => {
    if (state.status === "success" && !departmentId) form.reset(values);
  }, [departmentId, form, state.status, values]);

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      noValidate
      onSubmit={form.handleSubmit((input) => {
        const data = new FormData();
        if (departmentId) data.set("departmentId", departmentId);
        data.set("name", input.name);
        data.set("establishmentId", input.establishmentId ?? "");
        startTransition(() => action(data));
      })}
    >
      <div className="md:col-span-2">
        <FormMessage message={state.message} />
      </div>
      <Field id="department-name" label="Nome" error={form.formState.errors.name?.message ?? state.fieldErrors?.name?.[0]}>
        <Input id="department-name" {...form.register("name")} />
      </Field>
      <Field id="department-establishment" label="Estabelecimento" error={state.fieldErrors?.establishmentId?.[0]}>
        <Select id="department-establishment" {...form.register("establishmentId")}>
          <option value="">Sem estabelecimento</option>
          {establishments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="md:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : departmentId ? "Salvar departamento" : "Adicionar departamento"}
        </Button>
      </div>
    </form>
  );
}
