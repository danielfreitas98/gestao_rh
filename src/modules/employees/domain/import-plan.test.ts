import { describe, expect, it } from "vitest";
import { matrixToRows, parseDelimited } from "@/modules/employees/domain/delimited";
import { planEmployeeImport, type ImportLookup } from "@/modules/employees/domain/import-plan";
import { assessImportHeaders } from "@/modules/privacy/domain/import-guard";

const lookup: ImportLookup = {
  cpfs: new Set(["12345678901"]),
  registrations: new Set(["10"]),
  departments: new Map([["produção", "dept-1"]]),
  establishments: new Map([["matriz", "est-1"]]),
  categories: new Map([["mensalista", "cat-1"]]),
  canChangeStatus: true,
};

function row(line: number, values: Record<string, string>) {
  return { line, values };
}

const valid = {
  matricula: "100",
  nome: "Ana Souza",
  cpf: "10987654321",
  "data de admissao": "01/02/2026",
  cargo: "Operador",
  funcao: "Operação",
  departamento: "Produção",
  estabelecimento: "Matriz",
  categoria: "Mensalista",
  situacao: "ativo",
  "tipo de contrato": "prazo indeterminado",
  regime: "tempo integral",
  "carga horaria semanal": "44",
  "jornada diaria": "8",
};

describe("plano de importação", () => {
  it("rejeita o arquivo inteiro quando uma linha tem CPF já cadastrado", () => {
    const result = planEmployeeImport(
      [
        row(2, valid),
        row(3, { ...valid, matricula: "101", cpf: "123.456.789-01", nome: "Bruno" }),
      ],
      lookup,
    );

    expect(result.records).toEqual([]);
    expect(result.issues).toEqual([
      { line: 3, message: "CPF já cadastrado nesta empresa." },
    ]);
  });

  it("rejeita o arquivo inteiro quando o CPF se repete nas linhas", () => {
    const result = planEmployeeImport(
      [
        row(2, valid),
        row(3, { ...valid, matricula: "101", nome: "Bruno" }),
      ],
      lookup,
    );

    expect(result.records).toEqual([]);
    expect(result.issues.map((issue) => issue.message)).toEqual([
      "CPF repetido no arquivo.",
      "CPF repetido no arquivo.",
    ]);
  });

  it("não devolve registros quando outra coluna da mesma leva falha", () => {
    const result = planEmployeeImport(
      [row(2, valid), row(3, { ...valid, matricula: "101", cpf: "11122233344", departamento: "Inexistente" })],
      lookup,
    );

    expect(result.records).toEqual([]);
    expect(result.issues).toEqual([
      { line: 3, message: "Departamento não cadastrado nesta empresa." },
    ]);
  });

  it("prepara a gravação somente quando todas as linhas passam", () => {
    const result = planEmployeeImport([row(2, valid)], lookup);

    expect(result.issues).toEqual([]);
    expect(result.records).toEqual([
      expect.objectContaining({
        registration: "100",
        cpf: "10987654321",
        hireDate: "2026-02-01",
        departmentId: "dept-1",
        establishmentId: "est-1",
        categoryId: "cat-1",
        status: "active",
        contract: expect.objectContaining({ weeklyMinutes: 2640, dailyMinutes: 480 }),
      }),
    ]);
  });

  it("impede o analista de importar situação diferente de ativo", () => {
    const result = planEmployeeImport([row(2, { ...valid, situacao: "desligado" })], {
      ...lookup,
      canChangeStatus: false,
    });

    expect(result.records).toEqual([]);
    expect(result.issues[0]?.message).toBe("Este perfil só importa funcionário ativo.");
  });
});

describe("leitura do arquivo", () => {
  it("entende o CSV separado por ponto e vírgula", () => {
    const matrix = parseDelimited(
      'matricula;nome;departamento\n100;Ana Souza;"Produção; Norte"\n',
    );
    const parsed = matrixToRows(matrix);

    expect(parsed.headers).toEqual(["matricula", "nome", "departamento"]);
    expect(parsed.rows[0]).toEqual({
      line: 2,
      values: {
        matricula: "100",
        nome: "Ana Souza",
        departamento: "Produção; Norte",
      },
    });
  });

  it("recusa cabeçalho de dado de saúde antes de montar o plano", () => {
    const parsed = matrixToRows([
      ["matricula", "nome", "cid"],
      ["100", "Ana", "J06"],
    ]);
    expect(assessImportHeaders("employee", parsed.headers).accepted).toBe(false);
  });
});
