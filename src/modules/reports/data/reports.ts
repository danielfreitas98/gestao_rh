import "server-only";

import ExcelJS from "exceljs";
import type { createClient } from "@/lib/supabase/server";
import { Temporal } from "temporal-polyfill";
import { isAttendanceSchemaMissing } from "@/modules/attendance/data/attendance";
import { meterName } from "@/modules/compliance/domain/parameters";
import { textPdf } from "@/modules/reports/domain/pdf";
import { addIsoDays } from "@/modules/schedules/domain/time";

type Client = Awaited<ReturnType<typeof createClient>>;
type Embedded<T> = T | T[] | null;

function one<T>(value: Embedded<T>) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

const classLabels: Record<string, string> = {
  labor_rule: "Regra trabalhista",
  contract: "Contrato",
  allocation: "Alocação",
  parameterization: "Pendência",
  adoption_conflict: "Conflito de adoção",
  attendance: "Ponto",
};

export async function complianceExport(supabase: Client, organizationId: string) {
  const analysis = await supabase
    .from("compliance_analyses")
    .select("id, period_start, period_end, status, created_at")
    .eq("organization_id", organizationId)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (analysis.error) return { missing: false, rows: [] as string[][] };
  if (!analysis.data) return { missing: false, rows: [["Sem análise concluída."]] };
  const occurrences = await supabase
    .from("compliance_occurrences")
    .select("work_date, class, severity, code, message, employees(name)")
    .eq("analysis_id", analysis.data.id)
    .order("work_date");
  if (occurrences.error) return { missing: false, rows: [] as string[][] };
  const rows = [["Análise", `${analysis.data.period_start} a ${analysis.data.period_end}`], ["Funcionário", "Data", "Classe", "Gravidade", "Medidor", "Mensagem"]];
  for (const row of occurrences.data ?? []) {
    const employee = one(row.employees as Embedded<{ name: string }>);
    rows.push([
      employee?.name ?? "Empresa",
      row.work_date ? String(row.work_date).slice(0, 10) : "",
      classLabels[row.class as string] ?? String(row.class),
      String(row.severity),
      meterName(String(row.code)),
      String(row.message),
    ]);
  }
  return { missing: false, rows };
}

export async function frequencyExport(supabase: Client, organizationId: string, from: string, to: string) {
  const listed = await supabase
    .from("attendance_records")
    .select("recorded_at, mark_type, approval_status, origin, nsr, employees(name)")
    .eq("organization_id", organizationId)
    .gte("recorded_at", `${addIsoDays(from, -1)}T00:00:00Z`)
    .lt("recorded_at", `${addIsoDays(to, 2)}T00:00:00Z`)
    .order("recorded_at")
    .limit(5000);
  if (listed.error) return { missing: isAttendanceSchemaMissing(listed.error), rows: [] as string[][] };
  const rows = [["Funcionário", "Quando", "Tipo", "Situação", "Origem", "NSR"]];
  for (const row of listed.data ?? []) {
    const local = Temporal.Instant.from(String(row.recorded_at)).toZonedDateTimeISO("America/Sao_Paulo").toPlainDate().toString();
    if (local < from || local > to) continue;
    const employee = one(row.employees as Embedded<{ name: string }>);
    rows.push([
      employee?.name ?? "Funcionário",
      String(row.recorded_at),
      String(row.mark_type),
      String(row.approval_status),
      String(row.origin),
      row.nsr ? String(row.nsr) : "",
    ]);
  }
  return { missing: false, rows };
}

export async function workbook(rows: string[][], sheetName: string) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(sheetName);
  for (const row of rows) sheet.addRow(row);
  const buffer = await book.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function pdf(rows: string[][]) {
  return textPdf(rows.map((row) => row.join(" | ")));
}
