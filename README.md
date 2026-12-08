# Gestão de jornadas

MVP de gestão da jornada de trabalho. A empresa cliente é a controladora dos dados. Esta aplicação é operadora. A privacidade está em [docs/lgpd.md](docs/lgpd.md) e a arquitetura em [docs/arquitetura.md](docs/arquitetura.md).

As fases 1 a 6 estão validadas: conta, empresa, funcionários, escalas, usuários, conformidade, simulador, férias, ponto sem foto, AFD e relatórios.

## Requisitos

- Node.js 24
- Projeto Supabase na região São Paulo (`sa-east-1`)

## Rodar localmente

1. Copie o modelo de ambiente e preencha as chaves do modelo novo:

```bash
cp .env.example .env.local
```

No Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

2. Instale e suba a aplicação:

```bash
npm install
npm run dev
```

3. Abra `http://localhost:3000`.

4. No Supabase, em Authentication, defina a Site URL como `http://localhost:3000` e inclua este redirect:

`http://localhost:3000/auth/callback`

`SUPABASE_SECRET_KEY` fica só no servidor. Não use o prefixo `NEXT_PUBLIC_` nessa chave e não versione `.env.local`.

## Aplicar as migrations

O banco já validado deste projeto já recebeu os nove arquivos iniciais. Não os execute de novo nele. Falta aplicar uma vez o arquivo da jornada 5x2, o décimo da lista.

Num projeto Supabase novo, abra o SQL Editor e execute, nesta ordem, o conteúdo de cada arquivo:

1. `supabase/migrations/20261207210000_profiles.sql`
2. `supabase/migrations/20261208015500_profiles_service_role.sql`
3. `supabase/migrations/20261208023000_company_and_employees.sql`
4. `supabase/migrations/20261208041000_import_employee_batch.sql`
5. `supabase/migrations/20261208053000_schedules.sql`
6. `supabase/migrations/20261208064000_organization_invites.sql`
7. `supabase/migrations/20261208070000_compliance.sql`
8. `supabase/migrations/20261208081000_simulations.sql`
9. `supabase/migrations/20261208093000_attendance.sql`
10. `supabase/migrations/20261208120000_jornada_5x2.sql`

Quem usa a CLI, com o projeto já vinculado, pode aplicar a pasta inteira com `supabase db push`. Esse comando envia o que ainda não foi aplicado. Não apague dados para “recomeçar” uma migration já aceita.

## Verificação

```bash
npm test
npm run lint
```

## Deploy na Vercel

O build é o padrão do Next.js: `npm run build`. Não há comando extra.

Na Vercel, em Settings, Environment Variables, crie as mesmas chaves do modelo novo para Production (e Preview, se for usar). `NEXT_PUBLIC_APP_URL` precisa ser a URL pública, por exemplo `https://gestao-rh.vercel.app`, sem barra no final. Variável com prefixo `NEXT_PUBLIC_` entra no bundle no momento do build. Se alterar uma delas, rode um novo deploy.

Em Project Settings, Node.js Version, escolha 24.x.

O arquivo `next.config.ts` autoriza imagens do Storage do Supabase (`*.supabase.co/storage/v1/object/`) e aceita envio de até 6 MB nas server actions. O AFD pode chegar a 5 MB. O mapa de frequência é um iframe do OpenStreetMap e não passa pelo otimizador de imagem.

Depois do primeiro deploy, no Supabase, em Authentication:

- Site URL: a URL da Vercel
- Redirect URLs: `https://sua-url.vercel.app/auth/callback`

Sem esse redirect, o cadastro e a recuperação de senha não voltam para a aplicação.

## Subir no GitHub e conectar na Vercel

O remote deste repositório já é `https://github.com/danielfreitas98/gestao_rh.git`.

1. Confirme que `.env.local` não entra no commit. Ele está no `.gitignore`.
2. Na raiz do projeto:

```bash
git add -A
git status
git commit -m "Fecha o MVP e prepara o deploy na Vercel."
git push origin main
```

3. Em [vercel.com/new](https://vercel.com/new), importe `danielfreitas98/gestao_rh`. O framework detectado é Next.js. Não altere o diretório raiz.
4. Cole as variáveis de ambiente antes de disparar o deploy.
5. Depois que a URL existir, atualize Site URL e Redirect URLs no Supabase e confira `NEXT_PUBLIC_APP_URL`.
6. Abra a URL, entre com uma conta e confira empresa, escala, conformidade e ponto.
