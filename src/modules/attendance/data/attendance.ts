import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { locationNoticeVersion } from "@/modules/attendance/domain/notice";
import type { PunchMark, RealizedContext, ScheduleBlock } from "@/modules/attendance/domain/realized";
import { addIsoDays } from "@/modules/schedules/domain/time";

type Client = Awaited<ReturnType<typeof createClient>>;
type Embedded<T> = T | T[] | null;

function one<T>(value: Embedded<T>) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export function isAttendanceSchemaMissing(error: { code?: string } | null) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "42703" || error.code === "PGRST204" || error.code === "PGRST205" || error.code === "PGRST202";
}

const migration = { missing: true, failed: false } as const;

export async function loadPunchContext(supabase: Client, organizationId: string, userId: string) {
  const link = await supabase
    .from("employee_user_links")
    .select("employee_id")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (link.error) return { missing: isAttendanceSchemaMissing(link.error), failed: !isAttendanceSchemaMissing(link.error), punch: null };
  if (!link.data) return { missing: false, failed: false, punch: null };

  const employeeId = link.data.employee_id as string;
  const [employee, notice, recent] = await Promise.all([
    supabase.from("employees").select("name, establishment_id").eq("id", employeeId).maybeSingle(),
    supabase.from("location_acknowledgements").select("id").eq("employee_id", employeeId).eq("notice_version", locationNoticeVersion).maybeSingle(),
    supabase
      .from("attendance_records")
      .select("id, recorded_at, mark_type, approval_status")
      .eq("employee_id", employeeId)
      .order("recorded_at", { ascending: false })
      .limit(8),
  ]);
  const error = employee.error ?? notice.error ?? recent.error;
  if (error) return { missing: isAttendanceSchemaMissing(error), failed: true, punch: null };

  let radiusMeters: number | null = null;
  let establishmentName = "Estabelecimento";
  if (employee.data?.establishment_id) {
    const establishment = await supabase
      .from("establishments")
      .select("name, geofence_radius_meters")
      .eq("id", employee.data.establishment_id)
      .maybeSingle();
    if (establishment.error) return { missing: isAttendanceSchemaMissing(establishment.error), failed: true, punch: null };
    establishmentName = establishment.data?.name ?? establishmentName;
    radiusMeters = (establishment.data?.geofence_radius_meters as number | null) ?? null;
  }

  return {
    missing: false,
    failed: false,
    punch: {
      employeeId,
      employeeName: (employee.data?.name as string) ?? "Funcionário",
      establishmentName,
      radiusMeters,
      acknowledged: Boolean(notice.data),
      recent: (recent.data ?? []).map((row) => ({
        id: row.id as string,
        recordedAt: row.recorded_at as string,
        markType: row.mark_type as string,
        approvalStatus: row.approval_status as string,
      })),
    },
  };
}

export type FrequencyRow = {
  id: string;
  employeeName: string;
  recordedAt: string;
  markType: string;
  approvalStatus: string;
  origin: string;
  latitude: number | null;
  longitude: number | null;
  nsr: string | null;
};

export async function listFrequency(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("attendance_records")
    .select("id, recorded_at, mark_type, approval_status, origin, latitude, longitude, nsr, employees(name)")
    .eq("organization_id", organizationId)
    .order("recorded_at", { ascending: false })
    .limit(80);
  if (listed.error) return { missing: isAttendanceSchemaMissing(listed.error), failed: !isAttendanceSchemaMissing(listed.error), rows: [] as FrequencyRow[] };
  return {
    missing: false,
    failed: false,
    rows: (listed.data ?? []).map((row) => {
      const employee = one(row.employees as Embedded<{ name: string }>);
      return {
        id: row.id as string,
        employeeName: employee?.name ?? "Funcionário",
        recordedAt: row.recorded_at as string,
        markType: row.mark_type as string,
        approvalStatus: row.approval_status as string,
        origin: row.origin as string,
        latitude: (row.latitude as number | null) ?? null,
        longitude: (row.longitude as number | null) ?? null,
        nsr: (row.nsr as string | null) ?? null,
      };
    }),
  };
}

export async function listAbsences(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("employee_absences")
    .select("id, kind, starts_on, ends_on, employees(name)")
    .eq("organization_id", organizationId)
    .order("starts_on", { ascending: false })
    .limit(80);
  if (listed.error) return { ...migration, rows: [] as { id: string; kind: string; startsOn: string; endsOn: string; employeeName: string }[], failed: !isAttendanceSchemaMissing(listed.error) };
  return {
    missing: false,
    failed: false,
    rows: (listed.data ?? []).map((row) => {
      const employee = one(row.employees as Embedded<{ name: string }>);
      return {
        id: row.id as string,
        kind: row.kind as string,
        startsOn: String(row.starts_on).slice(0, 10),
        endsOn: String(row.ends_on).slice(0, 10),
        employeeName: employee?.name ?? "Funcionário",
      };
    }),
  };
}

export async function listPeople(supabase: Client, organizationId: string) {
  const listed = await supabase.from("employees").select("id, name").eq("organization_id", organizationId).order("name").limit(200);
  if (listed.error) return [];
  return (listed.data ?? []).map((row) => ({ id: row.id as string, name: row.name as string }));
}

export async function listFences(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("establishments")
    .select("id, name, latitude, longitude, geofence_radius_meters")
    .eq("organization_id", organizationId)
    .order("name");
  if (listed.error) return { missing: isAttendanceSchemaMissing(listed.error), failed: true, rows: [] as { id: string; name: string; latitude: number | null; longitude: number | null; radiusMeters: number | null }[] };
  return {
    missing: false,
    failed: false,
    rows: (listed.data ?? []).map((row) => ({
      id: row.id as string,
      name: row.name as string,
      latitude: (row.latitude as number | null) ?? null,
      longitude: (row.longitude as number | null) ?? null,
      radiusMeters: (row.geofence_radius_meters as number | null) ?? null,
    })),
  };
}

export async function readLateTolerance(supabase: Client, organizationId: string) {
  const row = await supabase.from("attendance_parameters").select("late_tolerance_minutes").eq("organization_id", organizationId).maybeSingle();
  if (row.error) return { missing: isAttendanceSchemaMissing(row.error), minutes: null as number | null };
  return { missing: false, minutes: (row.data?.late_tolerance_minutes as number | null) ?? null };
}

export async function loadRealizedContext(supabase: Client, organizationId: string, periodStart: string, periodEnd: string): Promise<
  { missing: true; failed: false; context: null } | { missing: false; failed: true; context: null } | { missing: false; failed: false; context: RealizedContext }
> {
  const [punches, blocks, tolerance] = await Promise.all([
    supabase
      .from("attendance_records")
      .select("employee_id, recorded_at, mark_type, approval_status")
      .eq("organization_id", organizationId)
      .gte("recorded_at", `${addIsoDays(periodStart, -1)}T00:00:00Z`)
      .lt("recorded_at", `${addIsoDays(periodEnd, 2)}T00:00:00Z`)
      .limit(5000),
    supabase.from("employee_absences").select("employee_id, starts_on, ends_on").eq("organization_id", organizationId).lte("starts_on", periodEnd).gte("ends_on", periodStart),
    supabase.from("attendance_parameters").select("late_tolerance_minutes").eq("organization_id", organizationId).maybeSingle(),
  ]);
  const error = punches.error ?? blocks.error ?? tolerance.error;
  if (error) {
    if (isAttendanceSchemaMissing(error)) return { missing: true, failed: false, context: null };
    return { missing: false, failed: true, context: null };
  }
  const context: RealizedContext = {
    lateToleranceMinutes: (tolerance.data?.late_tolerance_minutes as number | null) ?? null,
    blocks: (blocks.data ?? []).map(
      (row): ScheduleBlock => ({
        employeeId: row.employee_id as string,
        startsOn: String(row.starts_on).slice(0, 10),
        endsOn: String(row.ends_on).slice(0, 10),
      }),
    ),
    punches: (punches.data ?? []).map(
      (row): PunchMark => ({
        employeeId: row.employee_id as string,
        recordedAt: row.recorded_at as string,
        markType: row.mark_type as PunchMark["markType"],
        approvalStatus: row.approval_status as PunchMark["approvalStatus"],
      }),
    ),
  };
  return { missing: false, failed: false, context };
}
