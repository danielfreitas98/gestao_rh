import { z } from "zod";

const publicEnvSchema = z.object({
  url: z.url(),
  anonKey: z.string().min(20),
});

export class SupabaseConfigError extends Error {
  constructor() {
    super("Supabase não configurado.");
    this.name = "SupabaseConfigError";
  }
}

export function getPublicEnv() {
  const parsed = publicEnvSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  if (!parsed.success) {
    return { ok: false as const };
  }

  return {
    ok: true as const,
    url: parsed.data.url,
    anonKey: parsed.data.anonKey,
  };
}

export function getAppUrl() {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return "http://localhost:3000";
  return null;
}

/** Nomes que nunca podem ir ao browser. A service role não usa prefixo público. */
export const SERVER_ONLY_ENV_NAMES = ["SUPABASE_SERVICE_ROLE_KEY"] as const;

export function isPublicEnvName(name: string) {
  return name.startsWith("NEXT_PUBLIC_");
}
