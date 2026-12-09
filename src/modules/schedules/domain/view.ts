import type { DayKind } from "@/modules/schedules/domain/cycle";
import type { ProposalNotice } from "@/modules/schedules/domain/proposal";

export type ScheduleListItem = {
  id: string;
  name: string;
  patternLabel: string;
  establishmentName: string;
  statusLabel: string;
  periodLabel: string;
  periodStart: string | null;
  periodEnd: string | null;
  publishedVersionId: string | null;
  draftVersionId: string | null;
};

export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string | null;
  allDay: boolean;
  kind: DayKind | "assignment";
  dayId: string;
};

export type ScheduleScreen = {
  scheduleId: string;
  name: string;
  establishmentName: string;
  patternLabel: string;
  timeZone: string;
  status: "draft" | "published";
  versionId: string;
  versionNumber: number;
  periodStart: string;
  periodEnd: string;
  calendarEnd: string;
  minimumRestMinutes: number;
  canEdit: boolean;
  canPublish: boolean;
  canRevise: boolean;
  versions: { id: string; number: number; status: "draft" | "published" }[];
  events: CalendarEvent[];
  dates: Record<string, string>;
  selectedDay: {
    id: string;
    workDate: string;
    kind: DayKind;
    shiftLabel: string | null;
    assigned: { id: string; name: string }[];
  } | null;
  candidates: { id: string; label: string }[];
  shortRests: { employeeName: string; restLabel: string; fromLabel: string; toLabel: string }[];
  proposal: ProposalNotice | null;
};
