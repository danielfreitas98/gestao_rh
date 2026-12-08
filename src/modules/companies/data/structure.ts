import "server-only";

import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export type EstablishmentRecord = {
  id: string;
  name: string;
  cnpj: string | null;
  city: string | null;
  state: string | null;
  timezone: string;
};

export type DepartmentRecord = {
  id: string;
  name: string;
  establishmentId: string | null;
  establishmentName: string | null;
};

export type CategoryRecord = {
  id: string;
  name: string;
};

export async function listStructure(supabase: Client, organizationId: string) {
  const [establishments, departments, categories] = await Promise.all([
    supabase
      .from("establishments")
      .select("id, name, cnpj, city, state, timezone")
      .eq("organization_id", organizationId)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name, establishment_id, establishments(name)")
      .eq("organization_id", organizationId)
      .order("name"),
    supabase.from("employee_categories").select("id, name").eq("organization_id", organizationId).order("name"),
  ]);

  return {
    establishments: (establishments.data ?? []).map(
      (row): EstablishmentRecord => ({
        id: row.id,
        name: row.name,
        cnpj: row.cnpj,
        city: row.city,
        state: row.state,
        timezone: row.timezone,
      }),
    ),
    departments: (departments.data ?? []).map((row): DepartmentRecord => {
      const related = row.establishments as { name: string } | { name: string }[] | null;
      const establishment = Array.isArray(related) ? related[0] : related;
      return {
        id: row.id,
        name: row.name,
        establishmentId: row.establishment_id,
        establishmentName: establishment?.name ?? null,
      };
    }),
    categories: (categories.data ?? []).map(
      (row): CategoryRecord => ({
        id: row.id,
        name: row.name,
      }),
    ),
  };
}
