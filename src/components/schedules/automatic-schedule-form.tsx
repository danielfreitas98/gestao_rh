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
}: {
  establishments: { id: string; name: string }[];
  periodStart: string;
  periodEnd: string;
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
        O período sugerido fica dentro de uma fase só. Se a operação abrir todos os dias, a equipe reveza os descansos para manter a cobertura. Um contrato mais curto reduz o turno de todo mundo, para ninguém passar da própria carga.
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
        <Field id="automatic-start" label="Entrada">
          <Input id="automatic-start" name="start" type="time" defaultValue="08:00" required />
        </Field>
        <Field id="automatic-from" label="Início">
          <Input id="automatic-from" name="periodStart" type="date" defaultValue={periodStart} required />
        </Field>
        <Field id="automatic-to" label="Fim">
          <Input id="automatic-to" name="periodEnd" type="date" defaultValue={periodEnd} required />
        </Field>
        <Field id="automatic-coverage" label="Funcionamento" hint="Depois de 16/12/2026, sábado com todo mundo só é possível no revezamento.">
          <Select id="automatic-coverage" name="coverage" defaultValue="weekdays">
            <option value="weekdays">Dias úteis, com folga no fim de semana</option>
            <option value="all_days">Todos os dias, com revezamento</option>
          </Select>
        </Field>
        <Field id="automatic-headcount" label="Pessoas por dia" hint="Mínimo que precisa estar escalado em cada dia de funcionamento.">
          <Input id="automatic-headcount" name="minimumOnDuty" type="number" min={1} max={500} defaultValue={1} required />
        </Field>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Gerando..." : "Gerar proposta"}
      </Button>
    </form>
  );
}
