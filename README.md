# Gestão de jornadas

Plataforma para cadastro da operação, escalas e conformidade trabalhista. A Fase 1 entrega autenticação, perfil da conta e as regras de privacidade que as próximas fases precisam respeitar.

A empresa cliente é a controladora dos dados. Esta aplicação é operadora. O detalhe está em [docs/lgpd.md](docs/lgpd.md). A arquitetura está em [docs/arquitetura.md](docs/arquitetura.md).

## Requisitos

- Node.js 24
- Projeto Supabase na região São Paulo (sa-east-1)

## Configuração

1. Copie `.env.example` para `.env.local` e preencha as chaves.
2. No Supabase, em Authentication, defina a Site URL como `http://localhost:3000` e inclua `http://localhost:3000/auth/callback` nos redirects.
3. Execute `supabase/migrations/20261207210000_profiles.sql` no SQL Editor, ou use a CLI do Supabase com `supabase db push`.
4. Suba a aplicação:

```bash
npm install
npm run dev
```

A chave `SUPABASE_SERVICE_ROLE_KEY` fica só no servidor. Não a coloque em variável com prefixo `NEXT_PUBLIC_`.

## Verificação

```bash
npm test
npm run lint
```

## Estado atual

Funciona com banco: login, cadastro, recuperação de senha, atualização de senha, nome do perfil e leitura desse perfil no início.

Ainda não existe cadastro de empresa, empregado ou escala. Esses módulos entram na Fase 2, já com filiação sindical em tabela separada e sem conteúdo de saúde.
