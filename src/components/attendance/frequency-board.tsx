"use client";

import { startTransition, useActionState, useState } from "react";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { idleFormState } from "@/lib/forms/state";
import { approvePunchAction } from "@/modules/attendance/application/actions";

type FrequencyRow = {
  id: string;
  employeeName: string;
  recordedAt: string;
  markType: string;
  approvalStatus: string;
  origin: string;
  latitude: number | null;
  longitude: number | null;
};

const markLabels: Record<string, string> = {
  in: "Entrada",
  break_start: "Início do intervalo",
  break_end: "Fim do intervalo",
  out: "Saída",
  mark: "Marcação",
};

const statusLabels: Record<string, string> = {
  pendente: "Pendente",
  aprovado: "Aprovado",
  fora_do_raio: "Fora do raio",
};

export function FrequencyBoard({ rows, canApprove }: { rows: FrequencyRow[]; canApprove: boolean }) {
  const [selected, setSelected] = useState(rows[0]?.id ?? "");
  const [state, action, pending] = useActionState(approvePunchAction, idleFormState);
  const current = rows.find((row) => row.id === selected) ?? null;
  const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
  const map = current?.latitude != null && current.longitude != null ? mapUrl(current.latitude, current.longitude) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {rows.length === 0 ? <li className="px-4 py-3 text-sm text-muted-foreground">Nenhuma marcação.</li> : null}
        {rows.map((row) => (
          <li key={row.id}>
            <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-sm hover:bg-muted/60" onClick={() => setSelected(row.id)}>
              <span>
                <span className="block font-medium">{row.employeeName}</span>
                <span className="text-muted-foreground">{when.format(new Date(row.recordedAt))} · {markLabels[row.markType] ?? row.markType} · {row.origin === "afd" ? "AFD" : "Aplicativo"}</span>
              </span>
              <span>{statusLabels[row.approvalStatus] ?? row.approvalStatus}</span>
            </button>
          </li>
        ))}
      </ul>
      <aside className="space-y-3">
        <FormMessage message={state.message} />
        {current && map ? (
          <figure className="space-y-2">
            <iframe title="Local da marcação" src={map} className="h-64 w-full rounded-md border border-border" />
            <figcaption className="text-sm">
              {current.approvalStatus === "fora_do_raio" ? "Fora do raio do estabelecimento." : current.approvalStatus === "pendente" ? "Pendente de aprovação." : "Marcação aprovada."}
            </figcaption>
          </figure>
        ) : (
          <p className="text-sm text-muted-foreground">{current?.origin === "afd" ? "A marcação veio do AFD e não tem coordenada." : "Selecione uma marcação com localização."}</p>
        )}
        {canApprove && current && current.approvalStatus !== "aprovado" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData();
              data.set("recordId", current.id);
              startTransition(() => action(data));
            }}
          >
            <Button type="submit" disabled={pending}>{pending ? "Aprovando..." : "Aprovar marcação"}</Button>
          </form>
        ) : null}
      </aside>
    </div>
  );
}

function mapUrl(latitude: number, longitude: number) {
  const pad = 0.01;
  const bbox = [longitude - pad, latitude - pad, longitude + pad, latitude + pad].join("%2C");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude}%2C${longitude}`;
}
