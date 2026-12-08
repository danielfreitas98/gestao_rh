# Arquitetura

Decisões aprovadas em 7 de dezembro de 2026, com a correção de LGPD aplicada na mesma data. O painel de planejamento permanece ao lado do chat. A regra normativa de privacidade está em [lgpd.md](./lgpd.md).

## Forma do sistema

Monólito Next.js (App Router) na Vercel, com Postgres, Auth e Storage no Supabase. Casos de uso ficam em `src/modules/*/application`. Regra pura fica em `src/modules/*/domain`. A interface não calcula jornada e não classifica dado sensível por conta própria.

A chave anon vai ao browser. `SUPABASE_SERVICE_ROLE_KEY` só existe no servidor. O cliente administrativo está em `src/lib/supabase/admin.ts`, marcado com `server-only`, e a Fase 1 não o utiliza.

A sessão é renovada em `src/proxy.ts` com `getClaims()`. Ações que gravam dado chamam `getUser()` de novo. Páginas privadas não confiam só no proxy.

## Fase 1, entregue nesta base

- Autenticação: entrar, criar conta, recuperar senha, definir nova senha, sair.
- Perfil com nome em `public.profiles` e e-mail somente no Auth.
- Layout com menu lateral recolhível e início lendo o perfil real.
- Regras de privacidade testadas, inclusive a separação entre ficha, filiação e saúde.

Empresas, empregados e escalas começam na Fase 2. O início não mostra contagem fictícia desses cadastros.

## Banco nesta fase

Uma tabela: `profiles`. Migration: `supabase/migrations/20261207210000_profiles.sql`.

RLS: cada usuário lê e atualiza só a própria linha. Inserção nasce do trigger em `auth.users`, no schema `private`.

## Variáveis

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
NEXT_PUBLIC_APP_URL
SUPABASE_SERVICE_ROLE_KEY
```

Crie o projeto Supabase em São Paulo. Em Authentication, Site URL e o redirect `http://localhost:3000/auth/callback` precisam existir antes do cadastro funcionar. Aplique a migration pelo SQL Editor ou pela CLI (`supabase db push`) depois de vincular o projeto.

## Fora deste núcleo

Simulador, ponto, custos, relatórios exportáveis e otimização matemática seguem nas fases 5 e 6. Limites trabalhistas continuam fora do código: medição no domínio, limite em regra adotada pela empresa.
