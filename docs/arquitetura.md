# Arquitetura

Decisões aprovadas em 7 de dezembro de 2026, com a correção de LGPD aplicada na mesma data. O painel de planejamento permanece ao lado do chat. A regra normativa de privacidade está em [lgpd.md](./lgpd.md).

## Forma do sistema

Monólito Next.js (App Router) na Vercel, com Postgres, Auth e Storage no Supabase. Casos de uso ficam em `src/modules/*/application`. Regra pura fica em `src/modules/*/domain`. A interface não calcula jornada e não classifica dado sensível por conta própria.

A chave publicável vai ao browser. `SUPABASE_SECRET_KEY` só existe no servidor. O cliente administrativo está em `src/lib/supabase/admin.ts`, marcado com `server-only`, e a Fase 1 não o utiliza.

A sessão é renovada em `src/proxy.ts` com `getClaims()`. Ações que gravam dado chamam `getUser()` de novo. Páginas privadas não confiam só no proxy.

## Fase 1, entregue nesta base

- Autenticação: entrar, criar conta, recuperar senha, definir nova senha, sair.
- Perfil com nome em `public.profiles` e e-mail somente no Auth.
- Layout com menu lateral recolhível e início lendo o perfil real.
- Regras de privacidade testadas, inclusive a separação entre ficha, filiação e saúde.

O início mostra a empresa ativa quando ela existe. As telas de empresa, funcionários e importação estão em `/empresa`, `/funcionarios` e `/funcionarios/importar`.

## Banco

Fase 1: `profiles`. Cada usuário lê e atualiza só a própria linha.

Fase 2: `organizations`, `organization_users`, `establishments`, `departments`, `cost_centers`, `employees`, `employee_cpf`, `employee_contracts`, `employee_restrictions`, `unions`, `employee_union_memberships` e `audit_logs`. Migrations: `supabase/migrations/20261208023000_company_and_employees.sql` e `supabase/migrations/20261208041000_import_employee_batch.sql`.

O criador da empresa vira administrador. Administrador e gestor de RH editam empresa, estabelecimento e departamento. Analista edita funcionário e contrato, sem alterar a situação do vínculo. Visualizador lê o nome e não lê CPF nem filiação. A auditoria de CPF e filiação guarda só a marca de redação. A importação grava a leva inteira numa função; qualquer erro desfaz tudo. O teste de isolamento está em `src/modules/companies/data/organization-isolation.test.ts`.

Fase 3: `schedules`, `schedule_versions`, `shift_definitions`, `schedule_days` e `schedule_assignments`. Migration: `supabase/migrations/20261208053000_schedules.sql`. A tela fica em `/escalas`. O assistente gera 5x2, 12x36, turno fixo e ciclo personalizado (6x1, 4x3 e revezamento). A versão publicada não muda; a revisão abre outro rascunho. Analista grava o rascunho e gestor ou administrador publica. O turno que cruza a meia-noite permanece um intervalo no fuso gravado na versão. Duas alocações da mesma pessoa não podem se sobrepor. O descanso entre jornadas é medido. O parâmetro `minimum_rest_minutes` da versão, com valor inicial de 660, não bloqueia a publicação.

Usuários: `organization_invites` e as funções de convite, aceite e listagem. Migration: `supabase/migrations/20261208064000_organization_invites.sql`. Administrador e gestor convidam, mudam papel e revogam. O convite não envia e-mail. Conta existente entra na hora; conta nova entra no próximo login com o mesmo e-mail. O último administrador ativo não é rebaixado nem revogado. A tela fica em `/configuracoes/usuarios`.

Fase 4: `legislation_sources`, `legal_rules`, `legal_rule_versions`, `organization_rule_adoptions`, `holidays`, `compliance_analyses` e `compliance_occurrences`. Migration: `supabase/migrations/20261208070000_compliance.sql`. Ela também grava `break_minutes` no turno. O Bundle CLT Padrão nasce `pending_review`. A ocorrência trabalhista só sai depois que a empresa adota o bundle. Sem adoção, o motor registra pendência de parametrização. Intervalo não informado também é pendência, não violação. Empate de prioridade vira conflito de adoção e nenhuma das regras empatadas é escolhida. Parâmetro inválido falha a análise inteira. A tela fica em `/conformidade`. Analista executa a análise; administrador e gestor adotam o bundle e cadastram feriado. A lista nacional traz só feriados fixos.

Fase 5: `simulation_scenarios` e `simulation_results`. Migration: `supabase/migrations/20261208081000_simulations.sql`. A tela fica em `/simulador`. Administrador e gestor escolhem uma escala, alteram horário, intervalo, quantidade de pessoas e uma contratação fictícia. O cálculo de cobertura, hora extra e custo estimado roda em memória e grava só o cenário. A hora extra usa o teto semanal adotado ou a carga do contrato. O valor da hora e o percentual extra são informados no cenário. A função `save_simulation` não atualiza a escala. O motor de conformidade compara a escala atual com a simulação e a tela lista as ocorrências que surgiriam.

## Variáveis

```text
SUPABASE_URL
SUPABASE_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY
SUPABASE_JWKS_URL
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
NEXT_PUBLIC_APP_URL
```

O modelo antigo continua aceito como reserva: `NEXT_PUBLIC_SUPABASE_ANON_KEY` no lugar da chave publicável e `SUPABASE_SERVICE_ROLE_KEY` no lugar da secret key. O modelo novo tem prioridade quando os dois estão preenchidos.

O browser do Next.js só recebe variáveis com prefixo `NEXT_PUBLIC_`. Por isso a URL e a chave publicável são repetidas com esse prefixo. A secret key não recebe o prefixo. Em produção, `NEXT_PUBLIC_APP_URL` é a URL pública da Vercel.

Crie o projeto Supabase em São Paulo. Em Authentication, Site URL e o redirect `http://localhost:3000/auth/callback` precisam existir antes do cadastro funcionar. Aplique a migration pelo SQL Editor ou pela CLI (`supabase db push`) depois de vincular o projeto.

Fase 6: `employee_absences`, `employee_user_links`, `location_acknowledgements`, `attendance_records`, `attendance_import_batches` e `attendance_parameters`. Migration: `supabase/migrations/20261208093000_attendance.sql`. Férias e indisponibilidade são só o período, sem motivo. O ponto em `/ponto` não tem foto: a localização é lida no toque, comparada com o raio informado no estabelecimento, e o aviso fica em `location_acknowledgements`. Fora do raio a marcação fica para o RH em `/frequencia`. O AFD da Portaria MTP 671 entra em `/frequencia/importar`; CRC-16 CCITT-TRUE e o hash SHA-256 do tipo 7 reprovam o arquivo, e CPF ausente rejeita o lote. A exportação fica em `/relatorios`. A análise de conformidade, quando a migration já foi aplicada, compara a escala com as marcações aprovadas e pode gerar atraso, falta e hora extra realizada. A tolerância de atraso é um número informado pela empresa.

## Fora deste núcleo

Folha oficial e otimização matemática continuam de fora. O custo do simulador é estimativa, não folha. O número do limite trabalhista fica no banco, não no código.
