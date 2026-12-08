"use client";

import { useMemo, useState } from "react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { meterLabels, meterName } from "@/modules/compliance/domain/parameters";
import type { OccurrenceView } from "@/modules/compliance/domain/view";

const pageSize = 50;

const classLabels: Record<string, string> = {
  labor_rule: "Regra trabalhista",
  contract: "Contrato",
  allocation: "Alocação",
  parameterization: "Pendência",
  adoption_conflict: "Conflito de adoção",
  attendance: "Ponto",
};

const severityLabels: Record<string, string> = {
  info: "Informação",
  attention: "Atenção",
  critical: "Crítica",
};

export function OccurrenceTable({ rows }: { rows: OccurrenceView[] }) {
  const [classCode, setClassCode] = useState("all");
  const [severity, setSeverity] = useState("all");
  const [code, setCode] = useState("all");
  const [employee, setEmployee] = useState("");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const name = employee.trim().toLocaleLowerCase("pt-BR");
    return rows.filter((row) => {
      if (classCode !== "all" && row.classCode !== classCode) return false;
      if (severity !== "all" && row.severityCode !== severity) return false;
      if (code !== "all" && row.code !== code) return false;
      if (name && !row.employeeName.toLocaleLowerCase("pt-BR").includes(name)) return false;
      return true;
    });
  }, [classCode, code, employee, rows, severity]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const visible = filtered.slice(current * pageSize, current * pageSize + pageSize);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <Field id="filter-class" label="Classe">
          <Select id="filter-class" value={classCode} onChange={(event) => { setClassCode(event.target.value); setPage(0); }}>
            <option value="all">Todas</option>
            {Object.entries(classLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field id="filter-severity" label="Gravidade">
          <Select id="filter-severity" value={severity} onChange={(event) => { setSeverity(event.target.value); setPage(0); }}>
            <option value="all">Todas</option>
            {Object.entries(severityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field id="filter-code" label="Medidor">
          <Select id="filter-code" value={code} onChange={(event) => { setCode(event.target.value); setPage(0); }}>
            <option value="all">Todos</option>
            {Object.entries(meterLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field id="filter-employee" label="Pessoa">
          <Input id="filter-employee" value={employee} onChange={(event) => { setEmployee(event.target.value); setPage(0); }} />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">{filtered.length} ocorrências</p>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <caption className="sr-only">Ocorrências da análise</caption>
          <thead className="bg-muted text-left text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Pessoa</th>
              <th className="px-4 py-3 font-medium">Data</th>
              <th className="px-4 py-3 font-medium">Classe</th>
              <th className="px-4 py-3 font-medium">Gravidade</th>
              <th className="px-4 py-3 font-medium">Medidor</th>
              <th className="px-4 py-3 font-medium">Leitura</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-muted-foreground">Nenhuma ocorrência com esse filtro.</td>
              </tr>
            ) : visible.map((row) => (
              <tr key={row.id} className="border-t border-border align-top">
                <td className="px-4 py-3">{row.employeeName}</td>
                <td className="px-4 py-3">{row.workDate}</td>
                <td className="px-4 py-3">{classLabels[row.classCode] ?? row.classCode}</td>
                <td className="px-4 py-3">{severityLabels[row.severityCode] ?? row.severityCode}</td>
                <td className="px-4 py-3">{meterName(row.code)}</td>
                <td className="px-4 py-3">
                  <span className="block">{row.message}</span>
                  {row.measured ? <span className="mt-1 block text-muted-foreground">{row.measured}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>Anterior</Button>
        <p className="text-sm text-muted-foreground">Página {current + 1} de {pageCount}</p>
        <Button type="button" variant="outline" disabled={current + 1 >= pageCount} onClick={() => setPage(current + 1)}>Próxima</Button>
      </div>
    </div>
  );
}
