import { describe, expect, it } from "vitest";
import { isPublicEnvName, SERVER_ONLY_ENV_NAMES } from "@/lib/env";
import { safeNextPath } from "@/lib/http/safe-path";
import { assessImportHeaders } from "@/modules/privacy/domain/import-guard";
import { maskCpf } from "@/modules/privacy/domain/mask";
import {
  assertScheduleBlock,
  employeeRecordFields,
  fieldPolicies,
  retentionPolicy,
  unavailabilityFields,
  usesEmployeeConsentForEmploymentProcessing,
} from "@/modules/privacy/domain/policy";
import { redactAuditDiff } from "@/modules/privacy/domain/redact";

describe("classificação de dados", () => {
  it("trata filiação sindical como dado sensível fora da ficha do empregado", () => {
    expect(fieldPolicies.unionMembership.dataClass).toBe("sensitive");
    expect(fieldPolicies.unionMembership.storage).toBe("employee_union_memberships");
    expect(fieldPolicies.unionMembership.readerRoles).not.toContain("viewer");
    expect(employeeRecordFields).not.toContain("union_id");
  });

  it("não armazena conteúdo de saúde nem motivo no bloqueio de escala", () => {
    expect(fieldPolicies.healthContent.storage).toBe("not-stored");
    expect(fieldPolicies.punchPhoto.storage).toBe("not-stored");
    expect(unavailabilityFields).not.toContain("reason");
    expect(
      assertScheduleBlock({
        startsOn: "2026-12-01",
        endsOn: "2026-12-05",
        reason: "afastamento médico",
      }).ok,
    ).toBe(false);
  });

  it("aceita indisponibilidade só com o intervalo", () => {
    expect(assertScheduleBlock({ startsOn: "2026-12-01", endsOn: "2026-12-05" }).ok).toBe(true);
  });

  it("não usa consentimento do empregado para o tratamento do vínculo", () => {
    expect(usesEmployeeConsentForEmploymentProcessing).toBe(false);
  });

  it("não fixa prazo legal de retenção no código", () => {
    expect(retentionPolicy.hardcodedLegalYears).toBeNull();
  });
});

describe("importação", () => {
  it("recusa CID e sindicato na ficha de empregado", () => {
    const result = assessImportHeaders("employee", ["nome", "cpf", "sindicato", "CID"]);
    expect(result.accepted).toBe(false);
    expect(result.rejected).toEqual(["CID"]);
    expect(result.unknown).toEqual(["sindicato"]);
  });

  it("aceita a ficha mínima e a filiação no catálogo separado", () => {
    expect(assessImportHeaders("employee", ["matricula", "nome", "cpf"]).accepted).toBe(true);
    expect(assessImportHeaders("union", ["matricula", "sindicato"]).accepted).toBe(true);
  });

  it("recusa diagnóstico mesmo que o catálogo seja o de filiação", () => {
    const result = assessImportHeaders("union", ["matricula", "diagnóstico"]);
    expect(result.accepted).toBe(false);
    expect(result.rejected).toEqual(["diagnóstico"]);
  });
});

describe("trilha e exibição", () => {
  it("omite o valor de filiação e de saúde na auditoria", () => {
    const diff = redactAuditDiff({
      union_id: { old: "sindicato-a", new: "sindicato-b" },
      cid: { old: "J06", new: null },
      status: { old: "active", new: "leave" },
    });

    expect(diff.union_id).toEqual({ old: null, new: null, redacted: true });
    expect(diff.cid).toEqual({ old: null, new: null, redacted: true });
    expect(diff.status).toEqual({ old: "active", new: "leave" });
  });

  it("mascara o CPF sem devolver os onze dígitos", () => {
    const masked = maskCpf("12345678901");
    expect(masked).toBe("***.***.***-01");
    expect(masked.replace(/\D/g, "")).not.toBe("12345678901");
  });
});

describe("limites de sessão e ambiente", () => {
  it("recusa redirecionamento para fora da aplicação", () => {
    expect(safeNextPath("https://example.com")).toBe("/dashboard");
    expect(safeNextPath("//example.com")).toBe("/dashboard");
    expect(safeNextPath("/configuracoes")).toBe("/configuracoes");
  });

  it("mantém a service role fora das variáveis públicas", () => {
    for (const name of SERVER_ONLY_ENV_NAMES) {
      expect(isPublicEnvName(name)).toBe(false);
    }
  });
});
