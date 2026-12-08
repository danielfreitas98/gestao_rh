import { normalizeHeader } from "@/modules/privacy/domain/import-guard";
import type { ImportSourceRow } from "@/modules/employees/domain/delimited";

export type ImportIssue = {
  line: number;
  message: string;
};

export type PlannedContract = {
  contractType: string;
  regime: string;
  weeklyMinutes: number;
  dailyMinutes: number;
  validFrom: string;
};

export type PlannedEmployee = {
  line: number;
  registration: string;
  name: string;
  cpf: string;
  hireDate: string;
  jobTitle: string | null;
  jobFunction: string | null;
  departmentId: string | null;
  establishmentId: string | null;
  categoryId: string | null;
  status: "active" | "leave" | "terminated";
  contract: PlannedContract | null;
};

export type ImportLookup = {
  cpfs: ReadonlySet<string>;
  registrations: ReadonlySet<string>;
  departments: ReadonlyMap<string, string>;
  establishments: ReadonlyMap<string, string>;
  categories: ReadonlyMap<string, string>;
  canChangeStatus: boolean;
};

const requiredHeaders = ["matricula", "nome", "cpf", "data de admissao"] as const;

const statusMap: Record<string, PlannedEmployee["status"]> = {
  ativo: "active",
  active: "active",
  afastado: "leave",
  leave: "leave",
  desligado: "terminated",
  terminated: "terminated",
};

export function nameKey(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

export function missingRequiredHeaders(headers: string[]) {
  const present = new Set(headers.map((header) => normalizeHeader(header)));
  return requiredHeaders.filter((header) => !present.has(header));
}

function parseDate(value: string) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const brazilian = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  const year = iso?.[1] ?? brazilian?.[3];
  const month = iso?.[2] ?? brazilian?.[2]?.padStart(2, "0");
  const day = iso?.[3] ?? brazilian?.[1]?.padStart(2, "0");
  if (!year || !month || !day) return null;
  const isoDate = `${year}-${month}-${day}`;
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== isoDate) return null;
  return isoDate;
}

function hoursToMinutes(value: string, maxHours: number) {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours < 0 || hours > maxHours) return null;
  return Math.round(hours * 60);
}

function optional(value: string | undefined) {
  const text = value?.trim() ?? "";
  return text.length === 0 ? null : text;
}

export function planEmployeeImport(rows: ImportSourceRow[], lookup: ImportLookup) {
  const issues: ImportIssue[] = [];
  const drafts: PlannedEmployee[] = [];
  const cpfLines = new Map<string, number[]>();
  const registrationLines = new Map<string, number[]>();

  if (rows.length === 0) {
    return { issues: [{ line: 1, message: "O arquivo não tem funcionários." }], records: [] };
  }

  if (rows.length > 500) {
    return {
      issues: [{ line: 1, message: "O arquivo passa de 500 funcionários. Nada foi gravado." }],
      records: [],
    };
  }

  for (const row of rows) {
    const registration = row.values.matricula?.trim() ?? "";
    const name = row.values.nome?.trim() ?? "";
    const cpf = (row.values.cpf ?? "").replace(/\D/g, "");
    const hireDate = parseDate(row.values["data de admissao"] ?? "");
    const statusText = (row.values.situacao ?? "").trim().toLocaleLowerCase("pt-BR");
    const status = statusText.length === 0 ? "active" : statusMap[statusText];
    const departmentName = optional(row.values.departamento);
    const establishmentName = optional(row.values.estabelecimento);
    const categoryName = optional(row.values.categoria);
    const contractType = optional(row.values["tipo de contrato"]);
    const regime = optional(row.values.regime);
    const weekly = row.values["carga horaria semanal"] ?? "";
    const daily = row.values["jornada diaria"] ?? "";
    const contractTouched = Boolean(contractType || regime || weekly.trim() || daily.trim());
    let rowFailed = false;

    const fail = (message: string) => {
      rowFailed = true;
      issues.push({ line: row.line, message });
    };

    if (registration.length < 1 || registration.length > 40) fail("Informe a matrícula.");
    if (name.length < 2 || name.length > 200) fail("Informe o nome.");
    if (!/^\d{11}$/.test(cpf)) fail("O CPF precisa ter 11 dígitos.");
    if (!hireDate) fail("A data de admissão precisa estar em dd/mm/aaaa ou aaaa-mm-dd.");
    if (!status) fail("A situação precisa ser ativo, afastado ou desligado.");
    if (status && status !== "active" && !lookup.canChangeStatus) {
      fail("Este perfil só importa funcionário ativo.");
    }

    let departmentId: string | null = null;
    let establishmentId: string | null = null;
    let categoryId: string | null = null;
    if (departmentName) {
      departmentId = lookup.departments.get(nameKey(departmentName)) ?? null;
      if (!departmentId) fail("Departamento não cadastrado nesta empresa.");
    }
    if (establishmentName) {
      establishmentId = lookup.establishments.get(nameKey(establishmentName)) ?? null;
      if (!establishmentId) fail("Estabelecimento não cadastrado nesta empresa.");
    }
    if (categoryName) {
      categoryId = lookup.categories.get(nameKey(categoryName)) ?? null;
      if (!categoryId) fail("Categoria não cadastrada nesta empresa.");
    }

    let contract: PlannedContract | null = null;
    if (contractTouched) {
      const weeklyMinutes = hoursToMinutes(weekly, 60);
      const dailyMinutes = hoursToMinutes(daily, 24);
      if (!contractType || !regime || weeklyMinutes === null || dailyMinutes === null) {
        fail("O contrato precisa de tipo, regime e horas semanal e diária.");
      } else if (hireDate) {
        contract = {
          contractType,
          regime,
          weeklyMinutes,
          dailyMinutes,
          validFrom: hireDate,
        };
      }
    }

    if (cpf.length === 11) {
      cpfLines.set(cpf, [...(cpfLines.get(cpf) ?? []), row.line]);
      if (lookup.cpfs.has(cpf)) fail("CPF já cadastrado nesta empresa.");
    }
    if (registration.length > 0) {
      registrationLines.set(registration, [...(registrationLines.get(registration) ?? []), row.line]);
      if (lookup.registrations.has(registration)) fail("Matrícula já cadastrada nesta empresa.");
    }

    if (!rowFailed && hireDate && status) {
      drafts.push({
        line: row.line,
        registration,
        name,
        cpf,
        hireDate,
        jobTitle: optional(row.values.cargo),
        jobFunction: optional(row.values.funcao),
        departmentId,
        establishmentId,
        categoryId,
        status,
        contract,
      });
    }
  }

  for (const lines of cpfLines.values()) {
    if (lines.length < 2) continue;
    for (const line of lines) issues.push({ line, message: "CPF repetido no arquivo." });
  }
  for (const lines of registrationLines.values()) {
    if (lines.length < 2) continue;
    for (const line of lines) issues.push({ line, message: "Matrícula repetida no arquivo." });
  }

  const unique = new Map<string, ImportIssue>();
  for (const issue of issues) unique.set(`${issue.line}:${issue.message}`, issue);
  const sorted = [...unique.values()].sort((left, right) => left.line - right.line || left.message.localeCompare(right.message, "pt-BR"));

  if (sorted.length > 0) return { issues: sorted, records: [] as PlannedEmployee[] };
  return { issues: sorted, records: drafts };
}
