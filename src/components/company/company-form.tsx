"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { idleFormState } from "@/lib/forms/state";
import { saveOrganizationAction } from "@/modules/companies/application/actions";
import { organizationSchema, type OrganizationInput } from "@/modules/companies/domain/schemas";

export function CompanyForm({
  values,
  canEdit,
}: {
  values: OrganizationInput;
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(saveOrganizationAction, idleFormState);
  const form = useForm<OrganizationInput>({
    resolver: zodResolver(organizationSchema),
    defaultValues: values,
  });

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      noValidate
      onSubmit={form.handleSubmit((input) => {
        const data = new FormData();
        for (const [key, value] of Object.entries(input)) data.set(key, value ?? "");
        startTransition(() => action(data));
      })}
    >
      <div className="md:col-span-2">
        <FormMessage message={state.message} />
      </div>
      <Field id="legalName" label="Razão social" error={form.formState.errors.legalName?.message ?? state.fieldErrors?.legalName?.[0]}>
        <Input id="legalName" disabled={!canEdit} {...form.register("legalName")} />
      </Field>
      <Field id="tradeName" label="Nome fantasia" error={state.fieldErrors?.tradeName?.[0]}>
        <Input id="tradeName" disabled={!canEdit} {...form.register("tradeName")} />
      </Field>
      <Field id="cnpj" label="CNPJ" error={form.formState.errors.cnpj?.message ?? state.fieldErrors?.cnpj?.[0]}>
        <Input id="cnpj" inputMode="numeric" disabled={!canEdit} {...form.register("cnpj")} />
      </Field>
      <Field id="cnae" label="CNAE" error={state.fieldErrors?.cnae?.[0]}>
        <Input id="cnae" disabled={!canEdit} {...form.register("cnae")} />
      </Field>
      <Field id="street" label="Logradouro" error={state.fieldErrors?.street?.[0]}>
        <Input id="street" disabled={!canEdit} {...form.register("street")} />
      </Field>
      <Field id="streetNumber" label="Número" error={state.fieldErrors?.streetNumber?.[0]}>
        <Input id="streetNumber" disabled={!canEdit} {...form.register("streetNumber")} />
      </Field>
      <Field id="district" label="Bairro" error={state.fieldErrors?.district?.[0]}>
        <Input id="district" disabled={!canEdit} {...form.register("district")} />
      </Field>
      <Field id="city" label="Cidade" error={state.fieldErrors?.city?.[0]}>
        <Input id="city" disabled={!canEdit} {...form.register("city")} />
      </Field>
      <Field id="state" label="UF" error={form.formState.errors.state?.message ?? state.fieldErrors?.state?.[0]}>
        <Input id="state" maxLength={2} disabled={!canEdit} {...form.register("state")} />
      </Field>
      <Field id="postalCode" label="CEP" error={form.formState.errors.postalCode?.message ?? state.fieldErrors?.postalCode?.[0]}>
        <Input id="postalCode" inputMode="numeric" disabled={!canEdit} {...form.register("postalCode")} />
      </Field>
      {canEdit ? (
        <div className="md:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando..." : "Salvar empresa"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
