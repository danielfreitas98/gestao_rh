import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";

/**
 * Cliente com service role. Só pode ser importado em código de servidor.
 * A Fase 1 não chama este cliente: convite e tarefas de plataforma usam na Fase 2.
 */
export function createAdminClient() {
  const env = getPublicEnv();
  const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env.ok || !serviceKey) {
    throw new Error("Cliente administrativo indisponível.");
  }

  return createClient(env.url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
