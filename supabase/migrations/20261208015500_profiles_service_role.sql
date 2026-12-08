-- A chave sb_secret_* entra no Postgres como service_role.
-- A migration inicial concedia leitura só ao papel authenticated.
-- Sem este grant, o cliente administrativo recebe permission denied.

grant select, insert, update, delete on table public.profiles to service_role;
