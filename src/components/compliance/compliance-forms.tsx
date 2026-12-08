"use client";

import { startTransition, useActionState } from "react";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { adoptBundleAction, adoptJornadaAction, deleteHolidayAction, runComplianceAction, saveHolidayAction } from "@/modules/compliance/application/actions";
import type { HolidayRow, VersionOption } from "@/modules/compliance/domain/view";

export function AdoptBundleButton() {
  const [state, action, pending] = useActionState(adoptBundleAction, idleFormState);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <Button type="submit" disabled={pending}>{pending ? "Adotando..." : "Adotar Bundle CLT Padrão"}</Button>
      <FormMessage message={state.message} />
    </form>
  );
}

export function AdoptJornadaButton() {
  const [state, action, pending] = useActionState(adoptJornadaAction, idleFormState);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Adotando..." : "Adotar jornada 5x2"}
      </Button>
      <FormMessage message={state.message} />
    </form>
  );
}

export function HolidayForm({ establishments }: { establishments: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(saveHolidayAction, idleFormState);
  return (
    <form
      className="grid gap-4 md:grid-cols-[160px_1fr_220px_auto] md:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <div className="md:col-span-4">
        <FormMessage message={state.message} />
      </div>
      <Field id="holiday-date" label="Data">
        <Input id="holiday-date" name="holidayDate" type="date" required />
      </Field>
      <Field id="holiday-name" label="Nome">
        <Input id="holiday-name" name="name" required minLength={2} maxLength={160} />
      </Field>
      <Field id="holiday-establishment" label="Abrangência">
        <Select id="holiday-establishment" name="establishmentId" defaultValue="">
          <option value="">Toda a empresa</option>
          {establishments.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </Select>
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Gravando..." : "Adicionar"}</Button>
    </form>
  );
}

export function DeleteHolidayButton({ holiday }: { holiday: HolidayRow }) {
  const [state, action, pending] = useActionState(deleteHolidayAction, idleFormState);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <input type="hidden" name="holidayId" value={holiday.id} />
      <Button type="submit" variant="outline" disabled={pending}>Remover</Button>
      <FormMessage message={state.message} />
    </form>
  );
}

export function AnalysisForm({ versions }: { versions: VersionOption[] }) {
  const [state, action, pending] = useActionState(runComplianceAction, idleFormState);
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <Field id="analysis-version" label="Versão da escala">
        <Select id="analysis-version" name="scheduleVersionId" defaultValue={versions[0]?.id ?? ""}>
          {versions.map((version) => (
            <option key={version.id} value={version.id}>{version.label}</option>
          ))}
        </Select>
      </Field>
      <Button type="submit" disabled={pending || versions.length === 0}>{pending ? "Analisando..." : "Analisar"}</Button>
      <FormMessage message={state.message} />
    </form>
  );
}
