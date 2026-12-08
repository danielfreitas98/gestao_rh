"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { idleFormState } from "@/lib/forms/state";
import { saveCategoryAction } from "@/modules/companies/application/actions";
import { categorySchema, type CategoryInput } from "@/modules/companies/domain/schemas";

export function CategoryForm({ categoryId, values }: { categoryId?: string; values: CategoryInput }) {
  const [state, action, pending] = useActionState(saveCategoryAction, idleFormState);
  const form = useForm<CategoryInput>({
    resolver: zodResolver(categorySchema),
    defaultValues: values,
  });

  useEffect(() => {
    if (state.status === "success" && !categoryId) form.reset(values);
  }, [categoryId, form, state.status, values]);

  return (
    <form
      className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end"
      noValidate
      onSubmit={form.handleSubmit((input) => {
        const data = new FormData();
        if (categoryId) data.set("categoryId", categoryId);
        data.set("name", input.name);
        startTransition(() => action(data));
      })}
    >
      <Field id="category-name" label="Nome" error={form.formState.errors.name?.message ?? state.fieldErrors?.name?.[0]}>
        <Input id="category-name" {...form.register("name")} />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Salvando..." : categoryId ? "Salvar categoria" : "Adicionar categoria"}
      </Button>
      <div className="md:col-span-2">
        <FormMessage message={state.message} />
      </div>
    </form>
  );
}
