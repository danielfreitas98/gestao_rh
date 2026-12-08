"use client";

import { startTransition, useActionState } from "react";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { deleteAbsenceAction, importAfdAction, linkEmployeeAction, saveAbsenceAction, saveGeofenceAction, saveToleranceAction } from "@/modules/attendance/application/actions";

type Person = { id: string; name: string };

export function AbsenceForm({ people }: { people: Person[] }) {
  const [state, action, pending] = useActionState(saveAbsenceAction, idleFormState);
  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <div className="md:col-span-2"><FormMessage message={state.message} /></div>
      <Field id="absence-employee" label="Funcionário">
        <Select id="absence-employee" name="employeeId" defaultValue={people[0]?.id ?? ""}>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </Select>
      </Field>
      <Field id="absence-kind" label="Tipo" hint="Indisponibilidade não guarda motivo, CID nem atestado.">
        <Select id="absence-kind" name="kind" defaultValue="vacation">
          <option value="vacation">Férias</option>
          <option value="unavailable">Indisponibilidade</option>
        </Select>
      </Field>
      <Field id="absence-start" label="Início"><Input id="absence-start" name="startsOn" type="date" required /></Field>
      <Field id="absence-end" label="Fim"><Input id="absence-end" name="endsOn" type="date" required /></Field>
      <div className="md:col-span-2"><Button type="submit" disabled={pending}>{pending ? "Gravando..." : "Gravar período"}</Button></div>
    </form>
  );
}

export function DeleteAbsenceButton({ absenceId }: { absenceId: string }) {
  const [state, action, pending] = useActionState(deleteAbsenceAction, idleFormState);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData();
        data.set("absenceId", absenceId);
        startTransition(() => action(data));
      }}
    >
      <FormMessage message={state.message} />
      <Button type="submit" variant="outline" disabled={pending}>Remover</Button>
    </form>
  );
}

export function LinkEmployeeForm({ people }: { people: Person[] }) {
  const [state, action, pending] = useActionState(linkEmployeeAction, idleFormState);
  return (
    <form
      className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <div className="md:col-span-3"><FormMessage message={state.message} /></div>
      <Field id="link-employee" label="Funcionário">
        <Select id="link-employee" name="employeeId" defaultValue={people[0]?.id ?? ""}>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </Select>
      </Field>
      <Field id="link-email" label="E-mail da conta" hint="A pessoa já precisa ter entrado na empresa, em geral como visualizador.">
        <Input id="link-email" name="email" type="email" required />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Vinculando..." : "Vincular"}</Button>
    </form>
  );
}

export function GeofenceForm({ establishmentId }: { establishmentId: string }) {
  const [state, action, pending] = useActionState(saveGeofenceAction, idleFormState);
  return (
    <form
      className="grid gap-3 md:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        data.set("establishmentId", establishmentId);
        startTransition(() => action(data));
      }}
    >
      <div className="md:col-span-3"><FormMessage message={state.message} /></div>
      <Field id={`lat-${establishmentId}`} label="Latitude"><Input id={`lat-${establishmentId}`} name="latitude" inputMode="decimal" /></Field>
      <Field id={`lng-${establishmentId}`} label="Longitude"><Input id={`lng-${establishmentId}`} name="longitude" inputMode="decimal" /></Field>
      <Field id={`radius-${establishmentId}`} label="Raio (m)" hint="Exemplo: 200. O sistema não presume esse valor.">
        <Input id={`radius-${establishmentId}`} name="radiusMeters" inputMode="numeric" />
      </Field>
      <div className="md:col-span-3"><Button type="submit" disabled={pending}>{pending ? "Gravando..." : "Gravar raio"}</Button></div>
    </form>
  );
}

export function ToleranceForm({ minutes }: { minutes: number | null }) {
  const [state, action, pending] = useActionState(saveToleranceAction, idleFormState);
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <Field id="late-minutes" label="Tolerância de atraso (min)" hint="Vazio: o atraso não é classificado. Não é um limite da lei.">
        <Input id="late-minutes" name="minutes" inputMode="numeric" defaultValue={minutes ?? ""} />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Gravando..." : "Gravar tolerância"}</Button>
      <FormMessage message={state.message} />
    </form>
  );
}

export function AfdImportForm() {
  const [state, action, pending] = useActionState(importAfdAction, idleFormState);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => action(new FormData(event.currentTarget)));
      }}
    >
      <FormMessage message={state.message} />
      <Field id="afd-file" label="Arquivo AFD (.txt)" hint="ISO 8859-1. O lote inteiro é rejeitado se um CPF não existir na empresa.">
        <Input id="afd-file" name="file" type="file" accept=".txt,text/plain" required />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Importando..." : "Importar AFD"}</Button>
    </form>
  );
}
