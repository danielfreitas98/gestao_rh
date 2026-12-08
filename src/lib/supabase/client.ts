import { createBrowserClient } from "@supabase/ssr";
import { getPublicEnv } from "@/lib/env";

export function createClient() {
  const env = getPublicEnv();
  if (!env.ok) return null;

  return createBrowserClient(env.url, env.publishableKey);
}
