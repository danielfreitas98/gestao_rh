/**
 * Regras de produto para a LGPD (Lei 13.709/2018).
 * Hipóteses de base legal ficam para o jurídico da empresa controladora confirmar.
 * Este módulo não é parecer jurídico.
 */

export const dataClasses = {
  ordinary: "ordinary",
  sensitive: "sensitive",
} as const;

export type DataClass = (typeof dataClasses)[keyof typeof dataClasses];

export const readerRoles = {
  accountOwner: "account_owner",
  companyAdmin: "company_admin",
  hrManager: "hr_manager",
  hrAnalyst: "hr_analyst",
  viewer: "viewer",
} as const;

export type FieldPolicy = {
  dataClass: DataClass;
  /** Tabela ou depósito. `not-stored` significa que o produto não persiste o valor. */
  storage: string;
  readerRoles: readonly string[];
  /** `redact-values` grava a mudança e omite o conteúdo antigo e o novo. */
  audit: "restricted-trail" | "redact-values" | "omit";
  purpose: string;
  legalHypothesis: string;
};

export const fieldPolicies = {
  accountName: {
    dataClass: dataClasses.ordinary,
    storage: "profiles",
    readerRoles: [readerRoles.accountOwner],
    audit: "restricted-trail",
    purpose: "Identificar a conta de acesso.",
    legalHypothesis:
      "Hipótese a validar pela controladora: art. 7º, V, da Lei 13.709/2018, para a conta do usuário.",
  },
  email: {
    dataClass: dataClasses.ordinary,
    storage: "auth.users",
    readerRoles: [readerRoles.accountOwner],
    audit: "omit",
    purpose: "Autenticar a conta. O e-mail não é copiado para profiles.",
    legalHypothesis:
      "Hipótese a validar pela controladora: art. 7º, V, da Lei 13.709/2018.",
  },
  cpf: {
    dataClass: dataClasses.ordinary,
    storage: "employees",
    readerRoles: [readerRoles.companyAdmin, readerRoles.hrManager, readerRoles.hrAnalyst],
    audit: "restricted-trail",
    purpose: "Identificar o vínculo. CPF não está no rol de dado sensível do art. 5º, II.",
    legalHypothesis:
      "Hipótese a validar pela controladora: art. 7º, II e V. O visualizador da escala não recebe CPF.",
  },
  employeeName: {
    dataClass: dataClasses.ordinary,
    storage: "employees",
    readerRoles: [
      readerRoles.companyAdmin,
      readerRoles.hrManager,
      readerRoles.hrAnalyst,
      readerRoles.viewer,
    ],
    audit: "restricted-trail",
    purpose: "Identificar a pessoa na escala e no contrato.",
    legalHypothesis:
      "Hipótese a validar pela controladora: art. 7º, II e V.",
  },
  unionMembership: {
    dataClass: dataClasses.sensitive,
    storage: "employee_union_memberships",
    readerRoles: [readerRoles.companyAdmin, readerRoles.hrManager, readerRoles.hrAnalyst],
    audit: "redact-values",
    purpose: "Selecionar o instrumento coletivo aplicável à jornada.",
    legalHypothesis:
      "Filiação a sindicato é dado sensível (art. 5º, II). Hipótese a validar: art. 11, II, “a” ou “d”. Não fica na ficha geral.",
  },
  punchPhoto: {
    dataClass: dataClasses.sensitive,
    storage: "not-stored",
    readerRoles: [],
    audit: "omit",
    purpose: "Fora de escopo. A marcação de ponto não guarda foto nem biometria.",
    legalHypothesis: "O produto não armazena imagem da pessoa.",
  },
  healthContent: {
    dataClass: dataClasses.sensitive,
    storage: "not-stored",
    readerRoles: [],
    audit: "omit",
    purpose: "Fora de escopo. A escala não precisa de diagnóstico, CID, laudo ou categoria clínica.",
    legalHypothesis:
      "Dado referente à saúde é sensível (art. 5º, II). O produto não armazena esse conteúdo.",
  },
} as const satisfies Record<string, FieldPolicy>;

/** Campos da ficha de empregado. Nenhum item sensível entra aqui. */
export const employeeRecordFields = [
  "registration",
  "name",
  "cpf",
  "hire_date",
  "job_title",
  "job_function",
  "department_id",
  "establishment_id",
  "category_id",
  "status",
] as const;

/** O bloqueio de escala só conhece o intervalo. Motivo clínico não é coluna. */
export const unavailabilityFields = [
  "employee_id",
  "starts_on",
  "ends_on",
  "blocks_schedule",
] as const;

export const usesEmployeeConsentForEmploymentProcessing = false;

export const retentionPolicy = {
  mode: "controller-parameter",
  hardcodedLegalYears: null,
  basis:
    "Art. 16 da Lei 13.709/2018: eliminar ao fim da finalidade e conservar o que uma obrigação legal mandar guardar. O prazo em anos é parâmetro da controladora, não um número fixo no código.",
} as const;

export function assertScheduleBlock(input: {
  startsOn: string;
  endsOn: string;
  reason?: unknown;
}) {
  if ("reason" in input && input.reason !== undefined) {
    return { ok: false as const, code: "health-reason-not-stored" as const };
  }

  return { ok: true as const, fields: unavailabilityFields };
}
