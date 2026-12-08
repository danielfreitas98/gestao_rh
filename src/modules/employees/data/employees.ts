import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { nameKey } from "@/modules/employees/domain/import-plan";
import type { EmployeeListItem } from "@/modules/employees/domain/schemas";

type Client = Awaited<ReturnType<typeof createClient>>;

export const employeePageSize = 20;

export type EmployeeDetail = {
  id: string;
  registration: string;
  name: string;
  hireDate: string;
  jobTitle: string;
  jobFunction: string;
  establishmentId: string;
  departmentId: string;
  categoryId: string;
  status: "active" | "leave" | "terminated";
  contractId: string;
  contractType: string;
  regime: string;
  weeklyHours: string;
  dailyHours: string;
  cpf: string;
  unionId: string;
  membershipId: string;
  unionValidFrom: string;
  unionValidTo: string;
};

function minutesToHours(value: number) {
  const hours = value / 60;
  return Number.isInteger(hours) ? String(hours) : String(hours).replace(".", ",");
}

export async function listEmployees(
  supabase: Client,
  organizationId: string,
  filters: { q: string; status: string; departmentId: string; page: number },
) {
  const page = Number.isFinite(filters.page) && filters.page > 0 ? filters.page : 1;
  const from = (page - 1) * employeePageSize;
  const to = from + employeePageSize - 1;
  let query = supabase
    .from("employees")
    .select("id, registration, name, hire_date, job_title, status, departments(name)", { count: "exact" })
    .eq("organization_id", organizationId)
    .order("name")
    .range(from, to);

  const term = filters.q.trim().replace(/[%_,()*]/g, "").slice(0, 80);
  if (term) query = query.or(`name.ilike.%${term}%,registration.ilike.%${term}%`);
  if (filters.status === "active" || filters.status === "leave" || filters.status === "terminated") {
    query = query.eq("status", filters.status);
  }
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      filters.departmentId,
    )
  ) {
    query = query.eq("department_id", filters.departmentId);
  }

  const result = await query;
  const rows = (result.data ?? []).map((row): EmployeeListItem => {
    const related = row.departments as { name: string } | { name: string }[] | null;
    const department = Array.isArray(related) ? related[0] : related;
    return {
      id: row.id,
      registration: row.registration,
      name: row.name,
      hireDate: row.hire_date,
      jobTitle: row.job_title,
      status: row.status,
      departmentName: department?.name ?? null,
    };
  });

  return {
    rows,
    total: result.count ?? 0,
    page,
    error: result.error ? "Não foi possível listar os funcionários." : null,
  };
}

export async function getEmployeeDetail(
  supabase: Client,
  organizationId: string,
  employeeId: string,
  readSensitive: boolean,
): Promise<EmployeeDetail | null> {
  const employee = await supabase
    .from("employees")
    .select(
      "id, registration, name, hire_date, job_title, job_function, establishment_id, department_id, category_id, status",
    )
    .eq("organization_id", organizationId)
    .eq("id", employeeId)
    .maybeSingle();

  if (employee.error || !employee.data) return null;

  const contract = await supabase
    .from("employee_contracts")
    .select("id, contract_type, regime, weekly_minutes, daily_minutes")
    .eq("employee_id", employeeId)
    .order("valid_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  let cpf = "";
  let unionId = "";
  let membershipId = "";
  let unionValidFrom = "";
  let unionValidTo = "";

  if (readSensitive) {
    const document = await supabase
      .from("employee_cpf")
      .select("cpf")
      .eq("employee_id", employeeId)
      .maybeSingle();
    cpf = document.data?.cpf ?? "";

    const membership = await supabase
      .from("employee_union_memberships")
      .select("id, union_id, valid_from, valid_to")
      .eq("employee_id", employeeId)
      .order("valid_from", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (membership.data) {
      membershipId = membership.data.id;
      unionId = membership.data.union_id;
      unionValidFrom = membership.data.valid_from;
      unionValidTo = membership.data.valid_to ?? "";
    }
  }

  return {
    id: employee.data.id,
    registration: employee.data.registration,
    name: employee.data.name,
    hireDate: employee.data.hire_date,
    jobTitle: employee.data.job_title ?? "",
    jobFunction: employee.data.job_function ?? "",
    establishmentId: employee.data.establishment_id ?? "",
    departmentId: employee.data.department_id ?? "",
    categoryId: employee.data.category_id ?? "",
    status: employee.data.status,
    contractId: contract.data?.id ?? "",
    contractType: contract.data?.contract_type ?? "",
    regime: contract.data?.regime ?? "",
    weeklyHours: contract.data ? minutesToHours(contract.data.weekly_minutes) : "",
    dailyHours: contract.data ? minutesToHours(contract.data.daily_minutes) : "",
    cpf,
    unionId,
    membershipId,
    unionValidFrom,
    unionValidTo,
  };
}

export async function listUnions(supabase: Client, organizationId: string) {
  const result = await supabase
    .from("unions")
    .select("id, name")
    .eq("organization_id", organizationId)
    .order("name");
  return result.data ?? [];
}

export async function importLookups(supabase: Client, organizationId: string) {
  const [departments, establishments, categories] = await Promise.all([
    supabase.from("departments").select("id, name").eq("organization_id", organizationId),
    supabase.from("establishments").select("id, name").eq("organization_id", organizationId),
    supabase.from("employee_categories").select("id, name").eq("organization_id", organizationId),
  ]);

  return {
    departments: new Map((departments.data ?? []).map((row) => [nameKey(row.name), row.id])),
    establishments: new Map((establishments.data ?? []).map((row) => [nameKey(row.name), row.id])),
    categories: new Map((categories.data ?? []).map((row) => [nameKey(row.name), row.id])),
  };
}

export async function existingIdentifiers(
  supabase: Client,
  organizationId: string,
  cpfs: string[],
  registrations: string[],
) {
  const cpfSet = new Set<string>();
  const registrationSet = new Set<string>();

  for (let index = 0; index < cpfs.length; index += 100) {
    const slice = cpfs.slice(index, index + 100);
    if (slice.length === 0) continue;
    const result = await supabase
      .from("employee_cpf")
      .select("cpf")
      .eq("organization_id", organizationId)
      .in("cpf", slice);
    for (const row of result.data ?? []) cpfSet.add(row.cpf);
  }

  for (let index = 0; index < registrations.length; index += 100) {
    const slice = registrations.slice(index, index + 100);
    if (slice.length === 0) continue;
    const result = await supabase
      .from("employees")
      .select("registration")
      .eq("organization_id", organizationId)
      .in("registration", slice);
    for (const row of result.data ?? []) registrationSet.add(row.registration);
  }

  return { cpfs: cpfSet, registrations: registrationSet };
}
