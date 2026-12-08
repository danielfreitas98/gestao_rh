import { fieldPolicies } from "@/modules/privacy/domain/policy";

export function normalizeHeader(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[_./-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Cabeçalhos que revelam dado que o produto não armazena.
 * A lista absoluta vence qualquer catálogo de importação.
 */
const rejectedHeaders = [
  "cid",
  "cid 10",
  "cid10",
  "diagnostico",
  "laudo",
  "atestado",
  "biometria",
  "impressao digital",
  "origem racial",
  "raca",
  "raca cor",
  "religiao",
  "opiniao politica",
  "filiacao partidaria",
  "vida sexual",
  "orientacao sexual",
  "genetico",
  "genoma",
] as const;

const rejected = new Set<string>(rejectedHeaders);

export const employeeImportHeaders = [
  "matricula",
  "nome",
  "cpf",
  "data de admissao",
  "cargo",
  "funcao",
  "departamento",
  "estabelecimento",
  "categoria",
  "situacao",
  "tipo de contrato",
  "regime",
  "carga horaria semanal",
  "jornada diaria",
] as const;

/** Importação separada. A ficha geral não aceita sindicato. */
export const unionImportHeaders = ["matricula", "sindicato", "inicio", "fim"] as const;

export type ImportCatalog = "employee" | "union";

const catalogs: Record<ImportCatalog, readonly string[]> = {
  employee: employeeImportHeaders,
  union: unionImportHeaders,
};

export function assessImportHeaders(catalog: ImportCatalog, headers: string[]) {
  const allowed = new Set(catalogs[catalog]);
  const rejectedFound: string[] = [];
  const unknown: string[] = [];

  for (const header of headers) {
    const normalized = normalizeHeader(header);
    if (!normalized) continue;
    if (rejected.has(normalized)) {
      rejectedFound.push(header);
      continue;
    }
    if (!allowed.has(normalized)) unknown.push(header);
  }

  return {
    accepted: rejectedFound.length === 0 && unknown.length === 0,
    rejected: rejectedFound,
    unknown,
  };
}

export function unionMembershipIsSeparateFromEmployeeFile() {
  return (
    fieldPolicies.unionMembership.storage === "employee_union_memberships" &&
    !employeeImportHeaders.includes("sindicato" as (typeof employeeImportHeaders)[number])
  );
}
