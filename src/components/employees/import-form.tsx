"use client";

import { startTransition, useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { importEmployeesAction } from "@/modules/employees/application/actions";
import { idleImportState } from "@/modules/employees/domain/import-state";

export function ImportForm() {
  const [state, action, pending] = useActionState(importEmployeesAction, idleImportState);
  const issues = state.issues ?? [];

  return (
    <div className="space-y-6">
      <form
        className="space-y-4"
        action={(formData) => {
          startTransition(() => action(formData));
        }}
      >
        {state.message ? (
          <p className="text-sm" role="status">
            {state.message}
          </p>
        ) : null}
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="file">
            Arquivo CSV ou XLSX
          </label>
          <Input
            id="file"
            name="file"
            type="file"
            accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Conferindo..." : "Importar"}
        </Button>
      </form>
      {issues.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <caption className="sr-only">Erros da importação</caption>
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Linha</th>
                <th className="px-4 py-3 font-medium">Erro</th>
              </tr>
            </thead>
            <tbody>
              {issues.slice(0, 100).map((issue) => (
                <tr key={`${issue.line}-${issue.message}`} className="border-t border-border">
                  <td className="px-4 py-3">{issue.line}</td>
                  <td className="px-4 py-3">{issue.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {issues.length > 100 ? (
            <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
              Mais {issues.length - 100} erros neste arquivo.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
