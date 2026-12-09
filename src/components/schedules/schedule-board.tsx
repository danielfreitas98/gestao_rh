"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { idleFormState, formatIsoDate } from "@/lib/forms/state";
import { DeleteDraftButton } from "@/components/schedules/delete-draft-button";
import {
  assignEmployeeAction,
  publishScheduleAction,
  reviseScheduleAction,
  unassignEmployeeAction,
} from "@/modules/schedules/application/actions";
import { formatDuration } from "@/modules/schedules/domain/time";
import type { ScheduleScreen } from "@/modules/schedules/domain/view";

const ScheduleCalendar = dynamic(
  () => import("@/components/schedules/schedule-calendar").then((module) => module.ScheduleCalendar),
  { ssr: false, loading: () => <p className="text-sm text-muted-foreground">Carregando calendário...</p> },
);

const kindLabels = { work: "Trabalho", off: "Folga", dsr: "DSR" };

export function ScheduleBoard({ screen }: { screen: ScheduleScreen }) {
  const [assignState, assign, assignPending] = useActionState(assignEmployeeAction, idleFormState);
  const [removeState, remove, removePending] = useActionState(unassignEmployeeAction, idleFormState);
  const [publishState, publish, publishPending] = useActionState(publishScheduleAction, idleFormState);
  const [reviseState, revise, revisePending] = useActionState(reviseScheduleAction, idleFormState);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{screen.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {screen.patternLabel} · {screen.establishmentName} · {screen.timeZone} ·{" "}
            {screen.status === "draft" ? `Rascunho ${screen.versionNumber}` : `Publicada ${screen.versionNumber}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {screen.versions.map((version) => (
            <Button key={version.id} asChild variant={version.id === screen.versionId ? "default" : "outline"} size="sm">
              <Link href={`/escalas/${screen.scheduleId}?versao=${version.id}`}>
                {version.status === "draft" ? `Rascunho ${version.number}` : `Publicada ${version.number}`}
              </Link>
            </Button>
          ))}
        </div>
      </div>

      <FormMessage message={publishState.message || reviseState.message} />
      <div className="flex flex-wrap gap-2">
        {screen.canPublish ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData();
              data.set("scheduleId", screen.scheduleId);
              data.set("versionId", screen.versionId);
              startTransition(() => publish(data));
            }}
          >
            <Button type="submit" disabled={publishPending}>
              {publishPending ? "Publicando..." : "Publicar"}
            </Button>
          </form>
        ) : null}
        {screen.canRevise ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData();
              data.set("scheduleId", screen.scheduleId);
              data.set("versionId", screen.versionId);
              startTransition(() => revise(data));
            }}
          >
            <Button type="submit" variant="outline" disabled={revisePending}>
              {revisePending ? "Abrindo..." : "Abrir revisão"}
            </Button>
          </form>
        ) : null}
        {screen.canEdit && !screen.canPublish ? (
          <p className="self-center text-sm text-muted-foreground">O analista grava o rascunho. A publicação fica com o gestor.</p>
        ) : null}
        {screen.status === "published" ? (
          <p className="self-center text-sm text-muted-foreground">Versão publicada. O conteúdo não muda; a revisão abre outro rascunho.</p>
        ) : null}
        {screen.canEdit ? <DeleteDraftButton scheduleId={screen.scheduleId} /> : null}
      </div>

      {screen.proposal ? (
        <div className="space-y-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
          <p>Proposta automática. A publicação continua manual.</p>
          {screen.proposal.shiftNote ? <p className="text-muted-foreground">{screen.proposal.shiftNote}</p> : null}
          {screen.proposal.sundayNote ? (
            <p className="text-muted-foreground">
              Parte da equipe trabalha no domingo para cobrir a operação. O descanso prefere o domingo, então isso fica para revisão.
            </p>
          ) : null}
          {screen.proposal.salaryNote ? (
            <p className="text-muted-foreground">
              O contrato pode informar uma carga acima do teto da fase. Esta escala não altera salário.
            </p>
          ) : null}
          {screen.proposal.coverageGaps.length > 0 ? (
            <ul className="space-y-1 text-muted-foreground">
              {screen.proposal.coverageGaps.map((gap) => (
                <li key={gap.date}>
                  {formatIsoDate(gap.date)}: {gap.onDuty} de {gap.required} pessoas.
                </li>
              ))}
            </ul>
          ) : null}
          {screen.proposal.excluded.length > 0 ? (
            <ul className="space-y-1 text-muted-foreground">
              {screen.proposal.excluded.map((person) => (
                <li key={`${person.name}-${person.reason}`}>
                  {person.name}: {person.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <ScheduleCalendar
          scheduleId={screen.scheduleId}
          versionId={screen.versionId}
          periodStart={screen.periodStart}
          calendarEnd={screen.calendarEnd}
          events={screen.events}
          dates={screen.dates}
        />
        <aside className="space-y-4 rounded-lg border border-border bg-card p-4">
          <h2 className="text-sm font-medium">Alocação</h2>
          {screen.selectedDay ? (
            <div className="space-y-3">
              <p className="text-sm">
                {formatIsoDate(screen.selectedDay.workDate)} · {kindLabels[screen.selectedDay.kind]}
              </p>
              {screen.selectedDay.shiftLabel ? <p className="text-sm text-muted-foreground">{screen.selectedDay.shiftLabel}</p> : null}
              <ul className="space-y-2">
                {screen.selectedDay.assigned.map((person) => (
                  <li key={person.id} className="flex items-center justify-between gap-2 text-sm">
                    <span>{person.name}</span>
                    {screen.canEdit ? (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          const data = new FormData();
                          data.set("scheduleId", screen.scheduleId);
                          data.set("assignmentId", person.id);
                          startTransition(() => remove(data));
                        }}
                      >
                        <Button type="submit" variant="outline" size="sm" disabled={removePending}>
                          Retirar
                        </Button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
              {screen.selectedDay.assigned.length === 0 ? <p className="text-sm text-muted-foreground">Ninguém neste dia.</p> : null}
              {screen.canEdit && screen.selectedDay.kind === "work" ? (
                <form
                  key={screen.selectedDay.id}
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    data.set("scheduleId", screen.scheduleId);
                    data.set("dayId", screen.selectedDay?.id ?? "");
                    startTransition(() => assign(data));
                  }}
                >
                  <Select name="employeeId" defaultValue={screen.candidates[0]?.id ?? ""} aria-label="Funcionário">
                    {screen.candidates.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.label}
                      </option>
                    ))}
                  </Select>
                  <Button type="submit" disabled={assignPending || screen.candidates.length === 0}>
                    {assignPending ? "Escalando..." : "Escalar"}
                  </Button>
                </form>
              ) : null}
              <FormMessage message={assignState.message || removeState.message} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Escolha um dia no calendário para alocar alguém.</p>
          )}
        </aside>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">Descanso entre jornadas</h2>
        <p className="text-sm text-muted-foreground">
          O parâmetro adotado nesta versão é {formatDuration(screen.minimumRestMinutes)}. A medição considera esta versão e as escalas vigentes dos outros quadros. A publicação não é bloqueada por um intervalo curto.
        </p>
        {screen.shortRests.length === 0 ? (
          <p className="text-sm">Nenhum intervalo medido ficou abaixo do parâmetro.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {screen.shortRests.map((gap) => (
              <li key={`${gap.employeeName}-${gap.fromLabel}-${gap.toLabel}`}>
                {gap.employeeName}: {gap.restLabel} entre {gap.fromLabel} e {gap.toLabel}.
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
