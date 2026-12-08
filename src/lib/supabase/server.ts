import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicEnv, SupabaseConfigError } from "@/lib/env";

export async function createClient() {
  const env = getPublicEnv();
  if (!env.ok) throw new SupabaseConfigError();

  const cookieStore = await cookies();

  return createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Em Server Component o proxy é quem grava o cookie renovado.
        }
      },
    },
  });
}
