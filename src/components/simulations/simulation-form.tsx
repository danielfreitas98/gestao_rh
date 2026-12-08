"use client";

import { startTransition, useActionState, useState } from "react";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { runSimulationAction } from "@/modules/simulations/application/actions";
import type { SimulationShift } from "@/modules/simulations/domain/input";
import { clockToMinutes, minutesToClock } from "@/modules/schedules/domain/time";

type HireRow = { key: string; name: string; shiftKey: string };

export function SimulationForm({
  versionId,
  shifts,
}: {
  versionId: string;
  shifts: SimulationShift[];
}) {
  const [state, action, pending] = useActionState(runSimulationAction, idleFormState);
  const [rows, setRows] = useState(shifts);
  const [hires, setHires] = useState<HireRow[]>([]);

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const overtime = Number(String(form.get("overtimePercent") ?? ""));
        form.set("scheduleVersionId", versionId);
        form.set(
          "scenario",
          JSON.stringify({
            name: String(form.get("name") ?? ""),
            hourlyReais: String(form.get("hourlyReais") ?? ""),
            overtimePercent: overtime,
            shifts: rows.map((shift) => ({
              key: shift.key,
              startMinute: shift.startMinute,
              endMinute: shift.endMinute,
              breakMinutes: shift.breakMinutes,
              headcount: shift.headcount,
            })),
            hires: hires.filter((hire) => hire.name.trim()).map((hire) => ({ name: hire.name.trim(), shiftKey: hire.shiftKey })),
          }),
        );
        startTransition(() => action(form));
      }}
    >
      <FormMessage message={state.message} />
      <div className="grid gap-4 md:grid-cols-3">
        <Field id="simulation-name" label="Nome do cenário">
          <Input id="simulation-name" name="name" required minLength={2} maxLength={160} />
        </Field>
        <Field id="simulation-rate" label="Valor da hora (R$)" hint="Estimativa informada por você. Não é salário nem folha.">
          <Input id="simulation-rate" name="hourlyReais" required inputMode="decimal" placeholder="25,50" />
        </Field>
        <Field id="simulation-extra" label="Percentual da hora extra" hint="0 a 300. O sistema não presume o adicional da lei.">
          <Input id="simulation-extra" name="overtimePercent" type="number" min={0} max={300} defaultValue={0} required />
        </Field>
      </div>

      <div className="space-y-4">
        {rows.map((shift) => (
          <fieldset key={shift.key} className="space-y-3 rounded-lg border border-border p-4">
            <legend className="px-1 text-sm font-medium">{shift.name}</legend>
            <p className="text-sm text-muted-foreground">
              {shift.people.length > 0 ? `Hoje: ${shift.people.join(", ")}.` : "Ninguém está neste turno."} A quantidade é o total desejado.
            </p>
            <div className="grid gap-3 md:grid-cols-4">
              <Field id={`start-${shift.key}`} label="Entrada">
                <Input
                  id={`start-${shift.key}`}
                  type="time"
                  value={minutesToClock(shift.startMinute)}
                  onChange={(event) => {
                    const minutes = clockToMinutes(event.target.value);
                    if (minutes != null) update(setRows, shift.key, { startMinute: minutes });
                  }}
                />
              </Field>
              <Field id={`end-${shift.key}`} label="Saída">
                <Input
                  id={`end-${shift.key}`}
                  type="time"
                  value={minutesToClock(shift.endMinute)}
                  onChange={(event) => {
                    const minutes = clockToMinutes(event.target.value);
                    if (minutes != null) update(setRows, shift.key, { endMinute: minutes });
                  }}
                />
              </Field>
              <Field id={`break-${shift.key}`} label="Intervalo (min)">
                <Input
                  id={`break-${shift.key}`}
                  inputMode="numeric"
                  value={shift.breakMinutes ?? ""}
                  onChange={(event) => {
                    const raw = event.target.value;
                    if (raw === "") update(setRows, shift.key, { breakMinutes: null });
                    else if (/^\d+$/.test(raw)) update(setRows, shift.key, { breakMinutes: Number(raw) });
                  }}
                />
              </Field>
              <Field id={`count-${shift.key}`} label="Pessoas">
                <Input
                  id={`count-${shift.key}`}
                  type="number"
                  min={0}
                  max={30}
                  value={shift.headcount}
                  onChange={(event) => update(setRows, shift.key, { headcount: Number(event.target.value) })}
                />
              </Field>
            </div>
          </fieldset>
        ))}
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-medium">Nova contratação</h2>
        <p className="text-sm text-muted-foreground">
          A pessoa existe só neste cenário. Se a quantidade não couber a contratação, o total sobe. Quem já está na escala cede a última vaga quando a quantidade fica menor.
        </p>
        {hires.map((hire) => (
          <div key={hire.key} className="grid gap-3 md:grid-cols-[1fr_220px_auto] md:items-end">
            <Field id={`hire-name-${hire.key}`} label="Nome">
              <Input
                id={`hire-name-${hire.key}`}
                value={hire.name}
                maxLength={80}
                onChange={(event) => setHires((current) => current.map((item) => (item.key === hire.key ? { ...item, name: event.target.value } : item)))}
              />
            </Field>
            <Field id={`hire-shift-${hire.key}`} label="Turno">
              <Select
                id={`hire-shift-${hire.key}`}
                value={hire.shiftKey}
                onChange={(event) => setHires((current) => current.map((item) => (item.key === hire.key ? { ...item, shiftKey: event.target.value } : item)))}
              >
                {rows.map((shift) => (
                  <option key={shift.key} value={shift.key}>{shift.name}</option>
                ))}
              </Select>
            </Field>
            <Button type="button" variant="outline" onClick={() => setHires((current) => current.filter((item) => item.key !== hire.key))}>
              Remover
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={hires.length >= 10 || rows.length === 0}
          onClick={() => setHires((current) => [...current, { key: `hire-${Date.now()}`, name: "", shiftKey: rows[0]?.key ?? "" }])}
        >
          Adicionar contratação
        </Button>
      </div>

      <Button type="submit" disabled={pending}>{pending ? "Simulando..." : "Simular"}</Button>
    </form>
  );
}

function update(setRows: (value: SimulationShift[] | ((current: SimulationShift[]) => SimulationShift[])) => void, key: string, patch: Partial<SimulationShift>) {
  setRows((current) => current.map((shift) => (shift.key === key ? { ...shift, ...patch } : shift)));
}
