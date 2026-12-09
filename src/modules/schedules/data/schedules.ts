import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { formatIsoDate } from "@/lib/forms/state";
import type { DayKind } from "@/modules/schedules/domain/cycle";
import { patternLabels, type SchedulePatternName } from "@/modules/schedules/domain/cycle";
import { readProposalNotice } from "@/modules/schedules/domain/proposal";
import { interjourneyGaps } from "@/modules/schedules/domain/rest";
import { addIsoDays, formatDuration, minutesToClock } from "@/modules/schedules/domain/time";
import type { ScheduleListItem, ScheduleScreen } from "@/modules/schedules/domain/view";

type Client = Awaited<ReturnType<typeof createClient>>;

type VersionRow = {
  id: string;
  schedule_id: string;
  version_number: number;
  status: "draft" | "published";
  period_start: string;
  period_end: string;
  time_zone: string;
  minimum_rest_minutes: number;
  pattern_snapshot: unknown;
};

type Embedded<T> = T | T[] | null;

function first<T>(value: Embedded<T>) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export function isScheduleSchemaMissing(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202" || error.code === "42883";
}

function statusLabel(version: { version_number: number; status: "draft" | "published" } | null) {
  if (!version) return "Sem versão";
  return version.status === "draft" ? `Rascunho ${version.version_number}` : `Publicada ${version.version_number}`;
}

function currentVersion(versions: VersionRow[]) {
  const draft = versions.find((version) => version.status === "draft");
  if (draft) return draft;
  return versions
    .filter((version) => version.status === "published")
    .sort((left, right) => right.version_number - left.version_number)[0] ?? null;
}

export async function listSchedules(supabase: Client, organizationId: string) {
  const listed = await supabase
    .from("schedules")
    .select("id, name, pattern, establishments(name), schedule_versions(id, version_number, status, period_start, period_end)")
    .eq("organization_id", organizationId)
    .order("name");

  if (listed.error) {
    return { items: [] as ScheduleListItem[], missing: isScheduleSchemaMissing(listed.error), failed: !isScheduleSchemaMissing(listed.error) };
  }

  const items = (listed.data ?? []).map((row) => {
    const versions = (row.schedule_versions ?? []) as Pick<VersionRow, "id" | "version_number" | "status" | "period_start" | "period_end">[];
    const draft = versions.find((version) => version.status === "draft");
    const published = versions
      .filter((version) => version.status === "published")
      .sort((left, right) => right.version_number - left.version_number)[0];
    const visible = published ?? draft ?? null;
    const establishment = first(row.establishments as Embedded<{ name: string }>);
    return {
      id: row.id as string,
      name: row.name as string,
      patternLabel: patternLabels[(row.pattern as SchedulePatternName) ?? "custom_cycle"] ?? "Escala",
      establishmentName: establishment?.name ?? "Estabelecimento",
      statusLabel: published ? statusLabel(published) : statusLabel(draft ?? null),
      periodLabel: visible ? `${formatIsoDate(visible.period_start)} – ${formatIsoDate(visible.period_end)}` : "—",
      periodStart: published ? String(published.period_start).slice(0, 10) : null,
      periodEnd: published ? String(published.period_end).slice(0, 10) : null,
      publishedVersionId: published?.id ?? null,
      draftVersionId: draft?.id ?? null,
    };
  });

  return { items, missing: false, failed: false };
}

export async function loadScheduleScreen(
  supabase: Client,
  organizationId: string,
  scheduleId: string,
  versionId: string,
  dayId: string,
  permissions: { editScheduleDraft: boolean; publishSchedule: boolean },
): Promise<{ screen: ScheduleScreen } | { missing: true } | { absent: true } | { failed: true }> {
  const scheduleQuery = await supabase
    .from("schedules")
    .select("id, name, pattern, establishment_id, establishments(name)")
    .eq("organization_id", organizationId)
    .eq("id", scheduleId)
    .maybeSingle();

  if (scheduleQuery.error) {
    return isScheduleSchemaMissing(scheduleQuery.error) ? { missing: true } : { failed: true };
  }
  const scheduleRow = scheduleQuery.data;
  if (!scheduleRow) return { absent: true };

  const versionsQuery = await supabase
    .from("schedule_versions")
    .select("id, schedule_id, version_number, status, period_start, period_end, time_zone, minimum_rest_minutes, pattern_snapshot")
    .eq("schedule_id", scheduleId)
    .order("version_number", { ascending: false });
  if (versionsQuery.error || !versionsQuery.data?.length) return { failed: true };

  const versions = versionsQuery.data as VersionRow[];
  const selected = versions.find((version) => version.id === versionId) ?? currentVersion(versions);
  if (!selected) return { failed: true };

  const [shiftsQuery, daysQuery, assignmentsQuery, peopleQuery] = await Promise.all([
    supabase
      .from("shift_definitions")
      .select("id, name, start_minute, end_minute")
      .eq("schedule_version_id", selected.id),
    supabase
      .from("schedule_days")
      .select("id, work_date, day_kind, shift_definition_id")
      .eq("schedule_version_id", selected.id)
      .order("work_date"),
    supabase
      .from("schedule_assignments")
      .select("id, schedule_day_id, employee_id, starts_at, ends_at, employees(name)")
      .eq("schedule_version_id", selected.id),
    supabase
      .from("employees")
      .select("id, name, registration, establishment_id, status")
      .eq("organization_id", organizationId)
      .eq("status", "active")
      .order("name"),
  ]);
  if (shiftsQuery.error || daysQuery.error || assignmentsQuery.error || peopleQuery.error) return { failed: true };

  const shifts = new Map(
    (shiftsQuery.data ?? []).map((shift) => [
      shift.id as string,
      {
        name: shift.name as string,
        label: `${shift.name as string} · ${minutesToClock(shift.start_minute as number)}–${minutesToClock(shift.end_minute as number)}`,
      },
    ]),
  );
  const days = daysQuery.data ?? [];
  const assignments = assignmentsQuery.data ?? [];
  const establishment = first(scheduleRow.establishments as Embedded<{ name: string }>);
  const hasDraft = versions.some((version) => version.status === "draft");
  const latestPublished = versions.find((version) => version.status === "published") ?? null;
  const names = new Map<string, string>();

  const events = [
    ...days.map((day) => {
      const kind = day.day_kind as DayKind;
      const shift = day.shift_definition_id ? shifts.get(day.shift_definition_id as string) : null;
      let title = "Folga";
      if (kind === "work") title = shift?.name ?? "Trabalho";
      if (kind === "dsr") title = "DSR";
      return {
        id: `day-${day.id as string}`,
        title,
        start: day.work_date as string,
        end: null,
        allDay: true,
        kind,
        dayId: day.id as string,
      };
    }),
    ...assignments.map((assignment) => {
      const employee = first(assignment.employees as Embedded<{ name: string }>);
      const name = employee?.name ?? "Funcionário";
      names.set(assignment.employee_id as string, name);
      return {
        id: `assignment-${assignment.id as string}`,
        title: name,
        start: assignment.starts_at as string,
        end: assignment.ends_at as string,
        allDay: false,
        kind: "assignment" as const,
        dayId: assignment.schedule_day_id as string,
      };
    }),
  ];

  const selectedDayRow = days.find((day) => day.id === dayId) ?? null;
  const selectedShift = selectedDayRow?.shift_definition_id
    ? shifts.get(selectedDayRow.shift_definition_id as string) ?? null
    : null;

  const candidates = (peopleQuery.data ?? [])
    .filter((person) => {
      const establishmentId = person.establishment_id as string | null;
      return establishmentId == null || establishmentId === scheduleRow.establishment_id;
    })
    .map((person) => ({
      id: person.id as string,
      label: `${person.registration as string} · ${person.name as string}`,
    }));

  const shortRests = await shortRestWarnings(supabase, {
    viewedVersionId: selected.id,
    viewedScheduleId: scheduleId,
    periodStart: selected.period_start,
    periodEnd: selected.period_end,
    timeZone: selected.time_zone,
    minimumRestMinutes: selected.minimum_rest_minutes,
    names,
  });

  return {
    screen: {
      scheduleId,
      name: scheduleRow.name as string,
      establishmentName: establishment?.name ?? "Estabelecimento",
      patternLabel: patternLabels[(scheduleRow.pattern as SchedulePatternName) ?? "custom_cycle"] ?? "Escala",
      timeZone: selected.time_zone,
      status: selected.status,
      versionId: selected.id,
      versionNumber: selected.version_number,
      periodStart: selected.period_start,
      periodEnd: selected.period_end,
      calendarEnd: addIsoDays(selected.period_end, 1),
      minimumRestMinutes: selected.minimum_rest_minutes,
      canEdit: permissions.editScheduleDraft && selected.status === "draft",
      canPublish: permissions.publishSchedule && selected.status === "draft",
      canRevise: permissions.editScheduleDraft && !hasDraft && latestPublished?.id === selected.id,
      versions: versions.map((version) => ({
        id: version.id,
        number: version.version_number,
        status: version.status,
      })),
      events,
      dates: Object.fromEntries(days.map((day) => [day.work_date as string, day.id as string])),
      selectedDay: selectedDayRow
        ? {
            id: selectedDayRow.id as string,
            workDate: selectedDayRow.work_date as string,
            kind: selectedDayRow.day_kind as DayKind,
            shiftLabel: selectedShift?.label ?? null,
            assigned: assignments
              .filter((assignment) => assignment.schedule_day_id === selectedDayRow.id)
              .map((assignment) => ({
                id: assignment.id as string,
                name: names.get(assignment.employee_id as string) ?? "Funcionário",
              })),
          }
        : null,
      candidates,
      shortRests,
      proposal: readProposalNotice(selected.pattern_snapshot),
    },
  };
}

async function shortRestWarnings(
  supabase: Client,
  input: {
    viewedVersionId: string;
    viewedScheduleId: string;
    periodStart: string;
    periodEnd: string;
    timeZone: string;
    minimumRestMinutes: number;
    names: Map<string, string>;
  },
) {
  const windowStart = `${addIsoDays(input.periodStart, -2)}T00:00:00Z`;
  const windowEnd = `${addIsoDays(input.periodEnd, 2)}T23:59:59Z`;
  const employeeIds = [...input.names.keys()];
  if (employeeIds.length === 0) return [];

  const nearby = await supabase
    .from("schedule_assignments")
    .select("id, employee_id, starts_at, ends_at, schedule_version_id, schedule_versions(id, schedule_id, status, version_number), employees(name)")
    .in("employee_id", employeeIds)
    .lte("starts_at", windowEnd)
    .gte("ends_at", windowStart);
  if (nearby.error || !nearby.data?.length) return [];

  const scheduleIds = [
    ...new Set(
      nearby.data
        .map((row) => first(row.schedule_versions as Embedded<{ schedule_id: string }>)?.schedule_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const versionQuery = await supabase
    .from("schedule_versions")
    .select("id, schedule_id, status, version_number")
    .in("schedule_id", scheduleIds);
  if (versionQuery.error) return [];

  const publishedMax = new Map<string, number>();
  for (const version of versionQuery.data ?? []) {
    if (version.status !== "published") continue;
    const schedule = version.schedule_id as string;
    publishedMax.set(schedule, Math.max(publishedMax.get(schedule) ?? 0, version.version_number as number));
  }
  const currentIds = new Set(
    (versionQuery.data ?? [])
      .filter(
        (version) =>
          version.status === "draft" ||
          (version.status === "published" && version.version_number === publishedMax.get(version.schedule_id as string)),
      )
      .map((version) => version.id as string),
  );

  const intervals = [];
  for (const row of nearby.data) {
    const version = first(
      row.schedule_versions as Embedded<{ id: string; schedule_id: string; status: string; version_number: number }>,
    );
    if (!version) continue;
    const sameSchedule = version.schedule_id === input.viewedScheduleId;
    const include = version.id === input.viewedVersionId || (!sameSchedule && currentIds.has(version.id));
    if (!include) continue;
    const employee = first(row.employees as Embedded<{ name: string }>);
    if (employee?.name) input.names.set(row.employee_id as string, employee.name);
    intervals.push({
      employeeId: row.employee_id as string,
      startsAt: row.starts_at as string,
      endsAt: row.ends_at as string,
    });
  }

  const formatter = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: input.timeZone,
  });

  return interjourneyGaps(intervals, input.minimumRestMinutes)
    .filter((gap) => gap.belowMinimum)
    .slice(0, 20)
    .map((gap) => ({
      employeeName: input.names.get(gap.employeeId) ?? "Funcionário",
      restLabel: formatDuration(gap.restMinutes),
      fromLabel: formatter.format(new Date(gap.previousEnd)),
      toLabel: formatter.format(new Date(gap.nextStart)),
    }));
}
