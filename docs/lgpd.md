# Regras de privacidade do produto

Este documento registra como a plataforma trata dados pessoais. A empresa cliente é a **controladora**. A plataforma é **operadora** e segue as instruções dela (Lei 13.709/2018, arts. 5º, VI e VII, e 39).

As hipóteses de base legal abaixo são premissas para o jurídico da controladora confirmar. Este texto não é parecer.

## Correção em relação ao planejamento inicial

A primeira versão do planejamento dizia para guardar a categoria do afastamento sem CID e deixava a filiação sindical na ficha do empregado. As duas premissas estavam erradas.

O art. 5º, II, inclui no dado pessoal sensível o dado referente à saúde e a filiação a sindicato. A categoria “afastamento médico” já revela saúde. A filiação já é sensível mesmo sem qualquer diagnóstico.

## Papéis e consentimento

Não há checkbox de consentimento do empregado para cadastrar contrato, escala ou jornada. O art. 8º exige consentimento livre, e a relação de emprego compromete essa liberdade. O tratamento essencial do vínculo não se apoia nesse consentimento.

Para dado pessoal comum do vínculo, a hipótese de trabalho é o art. 7º, II (obrigação legal) e o art. 7º, V (execução de contrato), a confirmar pela controladora.

O art. 11 não inclui interesse legítimo nem a execução contratual genérica do art. 7º, V. Dado sensível usa o rol do art. 11. Para filiação sindical, a hipótese de trabalho é o art. 11, II, “a” (obrigação legal de observar o instrumento coletivo) ou “d” (exercício regular de direitos, inclusive em contrato), a confirmar pela controladora.

## O que a Fase 1 armazena

| Dado | Onde | Classe |
| --- | --- | --- |
| Nome da conta | `profiles.full_name` | Pessoal comum |
| E-mail e senha | Supabase Auth | Pessoal comum. O e-mail não é copiado para `profiles` |
| Sessão | Cookie httpOnly do Supabase | Credencial de acesso |

`profiles` não tem CPF, data de nascimento, filiação, saúde nem observação livre.

## O que as fases seguintes podem armazenar

| Dado | Onde | Quem lê | Auditoria |
| --- | --- | --- | --- |
| Nome, matrícula, cargo, contrato, escala | Tabelas do vínculo | Papéis da empresa, inclusive visualizador quando a tela precisar do nome | Trilha restrita a administrador e gestor de RH |
| CPF | `employees` | Administrador, gestor de RH e analista. Fora do visualizador e fora do log de aplicação | Trilha restrita. Na tela, máscara `***.***.***-99` |
| Filiação sindical | `employee_union_memberships` | Administrador, gestor de RH e analista | A trilha diz que mudou e não grava o valor |
| Indisponibilidade e férias | Intervalo de datas e o tipo férias ou indisponibilidade | Quem vê a escala | Sem motivo, CID ou atestado |
| Local da marcação de ponto | `attendance_records`, só no toque | RH e o próprio colaborador | Sem foto e sem rastreamento contínuo |
| Saúde, CID, laudo, atestado, biometria, origem racial, religião, opinião política, vida sexual | Não armazenar | Ninguém | Nada |

A importação de empregados recusa coluna fora do catálogo. CID, diagnóstico, biometria e os demais cabeçalhos da lista de rejeição recusam o arquivo mesmo que alguém os acrescente ao catálogo. Sindicato não entra no arquivo da ficha geral; a filiação tem catálogo próprio.

Não haverá campo de observação livre na ficha. Campo aberto vira depósito de dado sensível.

O MVP não coleta data de nascimento nem dado de criança ou adolescente (art. 14). Se o aprendiz entrar no produto, o fluxo será desenhado à parte, com revisão jurídica.

## Retenção e direitos do titular

O art. 16 manda eliminar o dado quando a finalidade acaba, com conservação quando uma obrigação legal exige a guarda. O código não fixa “cinco anos” nem conserva tudo para sempre por causa da auditoria. O prazo é parâmetro da controladora.

O art. 18 (acesso, correção, eliminação, portabilidade) fica previsto no desenho. A eliminação não apaga o que a obrigação legal manda guardar; esse restante permanece com acesso restrito.

O registro de operações do art. 37, do ponto de vista do operador, começa neste arquivo. Ele não substitui o registro da empresa controladora.

## Segurança

RLS, sessão verificada e separação da service role são medidas do art. 46. Não são base legal e não são política de retenção.

A service role existe só no servidor, sem prefixo `NEXT_PUBLIC_`. O cliente de navegação usa a chave anon.

Erros mostrados na interface usam texto fixo. A mensagem crua do banco não volta para o browser.

O projeto Supabase deve ser criado na região São Paulo (`sa-east-1`). Outra região é transferência internacional (art. 33) e exige um mecanismo escolhido pela controladora. O repositório não simula cláusulas padrão.

## Onde a regra vive no código

- `src/modules/privacy/domain/policy.ts`
- `src/modules/privacy/domain/import-guard.ts`
- `src/modules/privacy/domain/redact.ts`
- `src/modules/privacy/domain/mask.ts`
- `src/modules/privacy/domain/policy.test.ts`
