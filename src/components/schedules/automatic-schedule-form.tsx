"use client";

import { startTransition, useActionState } from "react";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { createAutomaticScheduleAction } from "@/modules/schedules/application/actions";

export function AutomaticScheduleForm({
  establishments,
  periodStart,
  periodEnd,
  adopted,
}: {
  establishments: { id: string; name: string }[];
  periodStart: string;
  periodEnd: string;
  adopted: boolean;
}) {
  const [state, action, pending] = useActionState(createAutomaticScheduleAction, idleFormState);

  return (
    <form
      className="max-w-3xl space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <FormMessage message={state.message} />
      <p className="text-sm text-muted-foreground">
        {adopted
          ? "A escala usa a jornada 5x2 já adotada: segunda a sexta, sábado e domingo sem trabalho. O calendário abre preenchido com os funcionários que cabem no turno."
          : "Adote a jornada 5x2 em Conformidade antes de gerar. Sem essa adoção, a escala não é criada."}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="automatic-establishment" label="Estabelecimento">
          <Select id="automatic-establishment" name="establishmentId" defaultValue={establishments[0]?.id ?? ""} required>
            {establishments.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="automatic-start" label="Entrada" hint="O fim do turno e o intervalo saem da regra adotada.">
          <Input id="automatic-start" name="start" type="time" defaultValue="08:00" required />
        </Field>
        <Field id="automatic-from" label="Início">
          <Input id="automatic-from" name="periodStart" type="date" defaultValue={periodStart} required />
        </Field>
        <Field id="automatic-to" label="Fim">
          <Input id="automatic-to" name="periodEnd" type="date" defaultValue={periodEnd} required />
        </Field>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Gerando..." : "Gerar escala"}
      </Button>
    </form>
  );
}
