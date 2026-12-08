const template = [
  "matricula;nome;cpf;data de admissao;cargo;funcao;departamento;estabelecimento;categoria;situacao;tipo de contrato;regime;carga horaria semanal;jornada diaria",
  "100;Ana Souza;10987654321;01/02/2026;Operador;Operação;Produção;Matriz;Mensalista;ativo;prazo indeterminado;tempo integral;44;8",
].join("\n");

export function GET() {
  return new Response(`\uFEFF${template}\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="funcionarios.csv"',
    },
  });
}
