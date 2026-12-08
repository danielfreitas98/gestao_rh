import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { clockToMinutes } from "@/modules/schedules/domain/time";
import type { ProposalEmployee } from "@/modules/schedules/domain/proposal";

type Client = Awaited<ReturnType<typeof createClient>>;

function covers(validFrom: string, validTo: string | null, periodStart: string, periodEnd: string) {
  return validFrom <= periodStart && (validTo == null || validTo >= periodEnd);
}

export async function loadProposalEmployees(
  supabase: Client,
  organizationId: string,
  establishmentId: string,
  periodStart: string,
  periodEnd: string,
): Promise<{ employees: ProposalEmployee[] } | { missing: true } | { failed: true }> {
  const [people, contracts, windows, absences] = await Promise.all([
    supabase.from("employees").select("id, name, status, establishment_id").eq("organization_id", organizationId).order("name"),
    supabase
      .from("employee_contracts")
      .select("employee_id, daily_minutes, weekly_minutes, valid_from, valid_to")
      .eq("organization_id", organizationId),
    supabase
      .from("employee_restrictions")
      .select("employee_id, weekday, start_local, end_local, valid_from, valid_to")
      .eq("organization_id", organizationId),
    supabase
      .from("employee_absences")
      .select("employee_id, starts_on, ends_on, blocks_schedule")
      .eq("organization_id", organizationId),
  ]);

  const firstError = people.error ?? contracts.error ?? windows.error ?? absences.error;
  if (firstError?.code === "42P01" || firstError?.code === "PGRST205" || firstError?.code === "42703") {
    return { missing: true };
  }
  if (firstError) return { failed: true };

  const contractsByPerson = new Map<string, NonNullable<ProposalEmployee["contract"]>[]>();
  for (const row of contracts.data ?? []) {
    const employeeId = row.employee_id as string;
    const current = contractsByPerson.get(employeeId) ?? [];
    current.push({
      dailyMinutes: row.daily_minutes as number,
      weeklyMinutes: row.weekly_minutes as number,
      validFrom: String(row.valid_from).slice(0, 10),
      validTo: row.valid_to ? String(row.valid_to).slice(0, 10) : null,
    });
    contractsByPerson.set(employeeId, current);
  }

  const windowsByPerson = new Map<string, ProposalEmployee["windows"]>();
  for (const row of windows.data ?? []) {
    const startMinute = clockToMinutes(String(row.start_local));
    const endMinute = clockToMinutes(String(row.end_local));
    if (startMinute == null || endMinute == null) continue;
    const employeeId = row.employee_id as string;
    const current = windowsByPerson.get(employeeId) ?? [];
    current.push({
      weekday: row.weekday as number,
      startMinute,
      endMinute,
      validFrom: String(row.valid_from).slice(0, 10),
      validTo: row.valid_to ? String(row.valid_to).slice(0, 10) : null,
    });
    windowsByPerson.set(employeeId, current);
  }

  const absencesByPerson = new Map<string, ProposalEmployee["absences"]>();
  for (const row of absences.data ?? []) {
    if (row.blocks_schedule === false) continue;
    const employeeId = row.employee_id as string;
    const current = absencesByPerson.get(employeeId) ?? [];
    current.push({
      startsOn: String(row.starts_on).slice(0, 10),
      endsOn: String(row.ends_on).slice(0, 10),
    });
    absencesByPerson.set(employeeId, current);
  }

  const employees = (people.data ?? []).flatMap((row) => {
    const personEstablishment = (row.establishment_id as string | null) ?? null;
    if (personEstablishment != null && personEstablishment !== establishmentId) return [];
    const employeeId = row.id as string;
    const options = contractsByPerson.get(employeeId) ?? [];
    const status = row.status === "leave" || row.status === "terminated" ? row.status : "active";
    return [
      {
        id: employeeId,
        name: row.name as string,
        status,
        establishmentId: personEstablishment,
        contract: options.find((item) => covers(item.validFrom, item.validTo, periodStart, periodEnd)) ?? options[0] ?? null,
        windows: windowsByPerson.get(employeeId) ?? [],
        absences: absencesByPerson.get(employeeId) ?? [],
      } satisfies ProposalEmployee,
    ];
  });

  return { employees };
}
