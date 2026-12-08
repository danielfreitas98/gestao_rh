"use client";

import { startTransition, useActionState, useState } from "react";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { idleFormState } from "@/lib/forms/state";
import { acknowledgeLocationAction, recordPunchAction } from "@/modules/attendance/application/actions";
import { locationNoticeParagraphs } from "@/modules/attendance/domain/notice";

const marks = [
  { type: "in", label: "Entrada" },
  { type: "break_start", label: "Início do intervalo" },
  { type: "break_end", label: "Fim do intervalo" },
  { type: "out", label: "Saída" },
] as const;

const statusLabels: Record<string, string> = {
  pendente: "Pendente",
  aprovado: "Aprovado",
  fora_do_raio: "Fora do raio",
};

export function PunchPanel({
  acknowledged,
  radiusMeters,
  recent,
}: {
  acknowledged: boolean;
  radiusMeters: number | null;
  recent: { id: string; recordedAt: string; markType: string; approvalStatus: string }[];
}) {
  const [noticeState, acknowledge, noticePending] = useActionState(acknowledgeLocationAction, idleFormState);
  const [punchState, punch, punchPending] = useActionState(recordPunchAction, idleFormState);
  const [localError, setLocalError] = useState("");
  const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

  if (!acknowledged && noticeState.status !== "success") {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(() => acknowledge(new FormData()));
        }}
      >
        <FormMessage message={noticeState.message || localError} />
        {locationNoticeParagraphs.map((paragraph) => (
          <p key={paragraph} className="text-sm">{paragraph}</p>
        ))}
        <Button type="submit" className="h-12 w-full" disabled={noticePending}>
          {noticePending ? "Registrando..." : "Li o aviso e quero registrar o ponto"}
        </Button>
      </form>
    );
  }

  function capture(markType: string) {
    setLocalError("");
    if (!navigator.geolocation) {
      setLocalError("Este aparelho não informou a localização.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const data = new FormData();
        data.set("markType", markType);
        data.set("latitude", String(position.coords.latitude));
        data.set("longitude", String(position.coords.longitude));
        startTransition(() => punch(data));
      },
      () => setLocalError("Não foi possível ler a localização. Libere o acesso e tente de novo."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  return (
    <div className="space-y-4">
      <FormMessage message={punchState.message || localError} />
      <p className="text-sm text-muted-foreground">
        {radiusMeters == null ? "O estabelecimento ainda não tem raio. A marcação fica pendente." : `Raio informado pela empresa: ${radiusMeters} m.`}
      </p>
      <div className="grid gap-3">
        {marks.map((mark) => (
          <Button key={mark.type} type="button" className="h-14 text-base" disabled={punchPending} onClick={() => capture(mark.type)}>
            {mark.label}
          </Button>
        ))}
      </div>
      <ul className="space-y-2 text-sm">
        {recent.map((row) => (
          <li key={row.id} className="rounded-md border border-border px-3 py-2">
            {when.format(new Date(row.recordedAt))} · {marks.find((mark) => mark.type === row.markType)?.label ?? "Marcação"} · {statusLabels[row.approvalStatus] ?? row.approvalStatus}
          </li>
        ))}
      </ul>
    </div>
  );
}
