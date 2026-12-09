"use client";

import { startTransition, useActionState, useMemo, useState } from "react";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleFormState } from "@/lib/forms/state";
import { formatIsoDate } from "@/lib/forms/state";
import { cn } from "@/lib/utils";
import { createScheduleAction } from "@/modules/schedules/application/actions";
import {
  generateScheduleDays,
  presetFourByThree,
  presetRotating,
  presetSixByOneCycle,
  presetSixByOneWeek,
  weekdayLabels,
  type CycleStep,
  type DayKind,
  type SchedulePattern,
  type SchedulePatternName,
  type ShiftDraft,
} from "@/modules/schedules/domain/cycle";
import { initialRestMinutes } from "@/modules/schedules/domain/rest";
import { clockToMinutes, minutesToClock } from "@/modules/schedules/domain/time";

const assistants: { id: SchedulePatternName; title: string; detail: string }[] = [
  { id: "weekly_5x2", title: "5x2", detail: "Segunda a sexta, sábado de folga e domingo de DSR." },
  { id: "shift_12x36", title: "12x36", detail: "Doze horas de trabalho e trinta e seis de folga, diurno ou noturno." },
  { id: "fixed_shift", title: "Turno fixo", detail: "Os mesmos horários nos dias da semana escolhidos." },
  { id: "custom_cycle", title: "Ciclo personalizado", detail: "Serve para 6x1, 4x3 e revezamento. O modelo pode ser editado." },
];

const kindLabels: Record<DayKind, string> = { work: "Trabalho", off: "Folga", dsr: "DSR" };

export function ScheduleWizard({
  establishments,
  periodStart,
  periodEnd,
  canPublish,
}: {
  establishments: { id: string; name: string; timezone: string }[];
  periodStart: string;
  periodEnd: string;
  canPublish: boolean;
}) {
  const [state, action, pending] = useActionState(createScheduleAction, idleFormState);
  const [choice, setChoice] = useState<SchedulePatternName>("weekly_5x2");
  const [shiftName, setShiftName] = useState("Administrativo");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("17:00");
  const [breakText, setBreakText] = useState("");
  const [twelve, setTwelve] = useState<"day" | "night">("day");
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [dsrWeekday, setDsrWeekday] = useState<number | null>(0);
  const [mode, setMode] = useState<"week" | "cycle">("week");
  const openingPreset = presetSixByOneWeek();
  const [shifts, setShifts] = useState<ShiftDraft[]>(openingPreset.shifts);
  const [steps, setSteps] = useState<CycleStep[]>(openingPreset.steps);
  const [from, setFrom] = useState(periodStart);
  const [to, setTo] = useState(periodEnd);
  const [localMessage, setLocalMessage] = useState("");

  const pattern = useMemo(
    () => buildPattern({ choice, shiftName, start, end, breakText, weekdays, dsrWeekday, mode, shifts, steps }),
    [breakText, choice, dsrWeekday, end, mode, shiftName, shifts, start, steps, weekdays],
  );
  const preview = pattern ? generateScheduleDays(pattern, from, to) : null;

  function chooseAssistant(next: SchedulePatternName) {
    setChoice(next);
    setBreakText("");
    setLocalMessage("");
    if (next === "weekly_5x2") {
      setShiftName("Administrativo");
      setStart("08:00");
      setEnd("17:00");
    }
    if (next === "shift_12x36") applyTwelve("day");
    if (next === "fixed_shift") {
      setShiftName("Turno fixo");
      setStart("08:00");
      setEnd("17:00");
      setWeekdays([1, 2, 3, 4, 5]);
      setDsrWeekday(0);
    }
  }

  function applyTwelve(kind: "day" | "night") {
    setTwelve(kind);
    if (kind === "night") {
      setShiftName("Noturno");
      setStart("19:00");
      setEnd("07:00");
      return;
    }
    setShiftName("Diurno");
    setStart("07:00");
    setEnd("19:00");
  }

  function applyPreset(preset: SchedulePattern) {
    if (preset.type !== "custom_cycle") return;
    setChoice("custom_cycle");
    setMode(preset.mode);
    setShifts(preset.shifts);
    setSteps(preset.steps);
    setLocalMessage("");
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const nextPattern = buildPattern({ choice, shiftName, start, end, breakText, weekdays, dsrWeekday, mode, shifts, steps });
        if (!nextPattern) {
          setLocalMessage("Informe a entrada e a saída do turno.");
          return;
        }
        setLocalMessage("");
        const data = new FormData(event.currentTarget);
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        if (submitter instanceof HTMLButtonElement && submitter.name) data.set(submitter.name, submitter.value);
        data.set("pattern", JSON.stringify(nextPattern));
        startTransition(() => action(data));
      }}
    >
      <FormMessage message={localMessage || state.message} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="schedule-name" label="Nome" error={state.fieldErrors?.name?.[0]}>
          <Input id="schedule-name" name="name" required minLength={2} maxLength={160} />
        </Field>
        <Field id="schedule-establishment" label="Estabelecimento" error={state.fieldErrors?.establishmentId?.[0]}>
          <Select id="schedule-establishment" name="establishmentId" defaultValue={establishments[0]?.id}>
            {establishments.map((establishment) => (
              <option key={establishment.id} value={establishment.id}>
                {establishment.name} · {establishment.timezone}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="schedule-start" label="Início" error={state.fieldErrors?.periodStart?.[0]}>
          <Input id="schedule-start" name="periodStart" type="date" value={from} onChange={(event) => setFrom(event.target.value)} required />
        </Field>
        <Field id="schedule-end" label="Fim" error={state.fieldErrors?.periodEnd?.[0]}>
          <Input id="schedule-end" name="periodEnd" type="date" value={to} onChange={(event) => setTo(event.target.value)} required />
        </Field>
      </div>

      <Field
        id="schedule-rest"
        label="Descanso mínimo entre jornadas (minutos)"
        error={state.fieldErrors?.minimumRestMinutes?.[0]}
        hint="Parâmetro adotado nesta versão. O valor inicial é 660 minutos, 11 horas. A tela mede o intervalo real e a publicação não é bloqueada por esse número."
      >
        <Input
          id="schedule-rest"
          name="minimumRestMinutes"
          type="number"
          min={60}
          max={2880}
          defaultValue={initialRestMinutes}
          required
        />
      </Field>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Modelo</legend>
        <div className="grid gap-3 md:grid-cols-2">
          {assistants.map((assistant) => (
            <label
              key={assistant.id}
              className={cn(
                "cursor-pointer rounded-lg border border-border bg-card p-4",
                choice === assistant.id && "border-foreground",
              )}
            >
              <input
                className="sr-only"
                type="radio"
                name="assistant"
                value={assistant.id}
                checked={choice === assistant.id}
                onChange={() => chooseAssistant(assistant.id)}
              />
              <span className="block text-sm font-medium">{assistant.title}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{assistant.detail}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {choice === "shift_12x36" ? (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Turno de 12 horas</legend>
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="twelve" checked={twelve === "day"} onChange={() => applyTwelve("day")} />
              Diurno, 07:00 às 19:00
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="twelve" checked={twelve === "night"} onChange={() => applyTwelve("night")} />
              Noturno, 19:00 às 07:00
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            A saída menor que a entrada continua no dia seguinte, sem quebrar o turno. A folga do dia intercalado não é marcada como DSR; isso fica no ciclo personalizado. A equipe espelhada começa no dia seguinte.
          </p>
        </fieldset>
      ) : null}

      {choice !== "custom_cycle" ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Field id="shift-name" label="Nome do turno">
            <Input id="shift-name" value={shiftName} onChange={(event) => setShiftName(event.target.value)} />
          </Field>
          <Field id="shift-start" label="Entrada">
            <Input id="shift-start" type="time" value={start} onChange={(event) => setStart(event.target.value)} required />
          </Field>
          <Field id="shift-end" label="Saída">
            <Input id="shift-end" type="time" value={end} onChange={(event) => setEnd(event.target.value)} required />
          </Field>
        </div>
      ) : null}

      {choice !== "custom_cycle" ? (
        <Field
          id="shift-break"
          label="Intervalo não remunerado (minutos)"
          hint="Deixe vazio quando o intervalo não foi informado. A análise registra pendência e não desconta uma pausa imaginária."
        >
          <Input
            id="shift-break"
            inputMode="numeric"
            value={breakText}
            onChange={(event) => {
              const raw = event.target.value;
              if (raw === "" || /^\d+$/.test(raw)) setBreakText(raw);
            }}
          />
        </Field>
      ) : null}

      {choice === "fixed_shift" ? (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Dias de trabalho</legend>
          <div className="flex flex-wrap gap-3">
            {weekdayLabels.map((label, weekday) => (
              <label key={label} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={weekdays.includes(weekday)}
                  onChange={(event) => {
                    setWeekdays((current) =>
                      event.target.checked ? [...current, weekday].sort() : current.filter((day) => day !== weekday),
                    );
                    if (event.target.checked && dsrWeekday === weekday) setDsrWeekday(null);
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <Field id="fixed-dsr" label="DSR">
            <Select
              id="fixed-dsr"
              value={dsrWeekday == null ? "" : String(dsrWeekday)}
              onChange={(event) => setDsrWeekday(event.target.value === "" ? null : Number(event.target.value))}
            >
              <option value="">Sem DSR marcado</option>
              {weekdayLabels.map((label, weekday) => (
                <option key={label} value={weekday} disabled={weekdays.includes(weekday)}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </fieldset>
      ) : null}

      {choice === "custom_cycle" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => applyPreset(presetSixByOneWeek())}>
              6x1 com DSR no domingo
            </Button>
            <Button type="button" variant="outline" onClick={() => applyPreset(presetSixByOneCycle())}>
              6x1 em ciclo
            </Button>
            <Button type="button" variant="outline" onClick={() => applyPreset(presetFourByThree())}>
              4x3
            </Button>
            <Button type="button" variant="outline" onClick={() => applyPreset(presetRotating())}>
              Revezamento manhã, tarde e noite
            </Button>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Turnos</legend>
            {shifts.map((shift) => (
              <div key={shift.key} className="grid gap-3 md:grid-cols-[1fr_120px_120px_140px_auto] md:items-end">
                <Field id={`custom-name-${shift.key}`} label="Nome">
                  <Input
                    id={`custom-name-${shift.key}`}
                    value={shift.name}
                    onChange={(event) => updateShift(setShifts, shift.key, { name: event.target.value })}
                  />
                </Field>
                <Field id={`custom-start-${shift.key}`} label="Entrada">
                  <Input
                    id={`custom-start-${shift.key}`}
                    type="time"
                    value={minutesToClock(shift.startMinute)}
                    onChange={(event) => {
                      const minutes = clockToMinutes(event.target.value);
                      if (minutes != null) updateShift(setShifts, shift.key, { startMinute: minutes });
                    }}
                  />
                </Field>
                <Field id={`custom-end-${shift.key}`} label="Saída">
                  <Input
                    id={`custom-end-${shift.key}`}
                    type="time"
                    value={minutesToClock(shift.endMinute)}
                    onChange={(event) => {
                      const minutes = clockToMinutes(event.target.value);
                      if (minutes != null) updateShift(setShifts, shift.key, { endMinute: minutes });
                    }}
                  />
                </Field>
                <Field id={`custom-break-${shift.key}`} label="Intervalo">
                  <Input
                    id={`custom-break-${shift.key}`}
                    inputMode="numeric"
                    value={shift.breakMinutes ?? ""}
                    onChange={(event) => {
                      const raw = event.target.value;
                      if (raw === "") updateShift(setShifts, shift.key, { breakMinutes: null });
                      else if (/^\d+$/.test(raw)) updateShift(setShifts, shift.key, { breakMinutes: Number(raw) });
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  disabled={shifts.length === 1}
                  onClick={() => removeShift(shift.key, setShifts, setSteps)}
                >
                  Remover
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={shifts.length >= 6}
              onClick={() =>
                setShifts((current) => {
                  const keys = new Set(current.map((shift) => shift.key));
                  let index = current.length + 1;
                  while (keys.has(`turno${index}`)) index += 1;
                  return [
                    ...current,
                    {
                      key: `turno${index}`,
                      name: `Turno ${index}`,
                      startMinute: 8 * 60,
                      endMinute: 17 * 60,
                    },
                  ];
                })
              }
            >
              Adicionar turno
            </Button>
            <p className="text-xs text-muted-foreground">
              O intervalo é opcional. Vazio significa que ele não foi informado.
            </p>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Etapas</legend>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="cycle-mode"
                  checked={mode === "week"}
                  onChange={() => {
                    setMode("week");
                    setSteps((current) => normalizeWeek(current, shifts));
                  }}
                />
                Semana fixa
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="cycle-mode" checked={mode === "cycle"} onChange={() => setMode("cycle")} />
                Ciclo a partir da data inicial
              </label>
            </div>
            {(mode === "week" ? steps.slice(0, 7) : steps).map((step, index) => (
              <div key={`${mode}-${index}`} className="grid gap-3 md:grid-cols-[140px_160px_1fr_auto] md:items-end">
                <p className="text-sm font-medium">{mode === "week" ? weekdayLabels[index] : `Etapa ${index + 1}`}</p>
                <Field id={`step-kind-${index}`} label="Tipo">
                  <Select
                    id={`step-kind-${index}`}
                    value={step.kind}
                    onChange={(event) => {
                      const kind = event.target.value as DayKind;
                      replaceStep(setSteps, index, {
                        kind,
                        shiftKey: kind === "work" ? (step.shiftKey ?? shifts[0]?.key ?? null) : null,
                      });
                    }}
                  >
                    <option value="work">Trabalho</option>
                    <option value="off">Folga</option>
                    <option value="dsr">DSR</option>
                  </Select>
                </Field>
                <Field id={`step-shift-${index}`} label="Turno">
                  <Select
                    id={`step-shift-${index}`}
                    value={step.shiftKey ?? ""}
                    disabled={step.kind !== "work"}
                    onChange={(event) => replaceStep(setSteps, index, { ...step, shiftKey: event.target.value })}
                  >
                    {shifts.map((shift) => (
                      <option key={shift.key} value={shift.key}>
                        {shift.name} · {minutesToClock(shift.startMinute)}–{minutesToClock(shift.endMinute)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {mode === "cycle" ? (
                  <Button type="button" variant="outline" disabled={steps.length === 1} onClick={() => setSteps((current) => current.filter((_, item) => item !== index))}>
                    Remover
                  </Button>
                ) : <span />}
              </div>
            ))}
            {mode === "cycle" ? (
              <Button
                type="button"
                variant="outline"
                disabled={steps.length >= 42}
                onClick={() => setSteps((current) => [...current, { kind: "off", shiftKey: null }])}
              >
                Adicionar etapa
              </Button>
            ) : null}
            <p className="text-xs text-muted-foreground">
              No 6x1 semanal o DSR fica no domingo. No ciclo, o DSR cai no sétimo dia a partir da data inicial, então cada equipe pode ter o seu.
            </p>
          </fieldset>
        </div>
      ) : null}

      <div className="space-y-2">
        <p className="text-sm font-medium">Primeiros dias</p>
        {preview && !preview.ok ? <p className="text-sm text-destructive">{preview.message}</p> : null}
        {preview && preview.ok ? (
          <div className="flex flex-wrap gap-2">
            {preview.value.days.slice(0, 14).map((day) => (
              <span key={day.workDate} className="rounded-md bg-muted px-2 py-1 text-xs">
                {formatIsoDate(day.workDate).slice(0, 5)} · {kindLabels[day.kind]}
                {day.shiftKey ? ` · ${preview.value.shifts.find((shift) => shift.key === day.shiftKey)?.name ?? ""}` : ""}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="intent" value="draft" disabled={pending || !preview?.ok}>
          {pending ? "Gerando..." : "Salvar rascunho"}
        </Button>
        {canPublish ? (
          <Button type="submit" name="intent" value="publish" variant="outline" disabled={pending || !preview?.ok}>
            Publicar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function buildPattern(input: {
  choice: SchedulePatternName;
  shiftName: string;
  start: string;
  end: string;
  breakText: string;
  weekdays: number[];
  dsrWeekday: number | null;
  mode: "week" | "cycle";
  shifts: ShiftDraft[];
  steps: CycleStep[];
}): SchedulePattern | null {
  if (input.choice === "custom_cycle") {
    const weekSteps = input.mode === "week" ? normalizeWeek(input.steps, input.shifts) : input.steps;
    return { type: "custom_cycle", mode: input.mode, shifts: input.shifts, steps: weekSteps };
  }
  const startMinute = clockToMinutes(input.start);
  const endMinute = clockToMinutes(input.end);
  if (startMinute == null || endMinute == null) return null;
  const breakMinutes = input.breakText.trim() === "" ? null : Number(input.breakText);
  const shift = { key: "turno", name: input.shiftName.trim() || "Turno", startMinute, endMinute, breakMinutes };
  if (input.choice === "weekly_5x2") return { type: "weekly_5x2", shift };
  if (input.choice === "shift_12x36") return { type: "shift_12x36", shift };
  return { type: "fixed_shift", shift, weekdays: input.weekdays, dsrWeekday: input.dsrWeekday };
}

function normalizeWeek(steps: CycleStep[], shifts: ShiftDraft[]) {
  return weekdayLabels.map((_, index) => {
    const step = steps[index];
    if (!step) return { kind: "off" as const, shiftKey: null };
    if (step.kind === "work" && !step.shiftKey) return { kind: "work" as const, shiftKey: shifts[0]?.key ?? null };
    return step;
  });
}

function updateShift(setShifts: (value: ShiftDraft[] | ((current: ShiftDraft[]) => ShiftDraft[])) => void, key: string, patch: Partial<ShiftDraft>) {
  setShifts((current) => current.map((shift) => (shift.key === key ? { ...shift, ...patch } : shift)));
}

function removeShift(
  key: string,
  setShifts: (value: ShiftDraft[] | ((current: ShiftDraft[]) => ShiftDraft[])) => void,
  setSteps: (value: CycleStep[] | ((current: CycleStep[]) => CycleStep[])) => void,
) {
  setShifts((current) => current.filter((shift) => shift.key !== key));
  setSteps((current) => current.map((step) => (step.shiftKey === key ? { kind: "off", shiftKey: null } : step)));
}

function replaceStep(
  setSteps: (value: CycleStep[] | ((current: CycleStep[]) => CycleStep[])) => void,
  index: number,
  step: CycleStep,
) {
  setSteps((current) => current.map((item, itemIndex) => (itemIndex === index ? step : item)));
}
