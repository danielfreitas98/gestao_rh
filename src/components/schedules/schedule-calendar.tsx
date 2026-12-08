"use client";

import ptBrLocale from "@fullcalendar/react/locales/pt-br";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import { useRouter } from "next/navigation";
import type { CalendarEvent } from "@/modules/schedules/domain/view";

import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "@fullcalendar/react/themes/classic/palette.css";

const colors: Record<CalendarEvent["kind"], string> = {
  work: "#1e3a5f",
  off: "#64748b",
  dsr: "#0f766e",
  assignment: "#b45309",
};

export function ScheduleCalendar({
  scheduleId,
  versionId,
  periodStart,
  calendarEnd,
  events,
  dates,
}: {
  scheduleId: string;
  versionId: string;
  periodStart: string;
  calendarEnd: string;
  events: CalendarEvent[];
  dates: Record<string, string>;
}) {
  const router = useRouter();

  function openDay(dayId: string | undefined) {
    if (!dayId) return;
    router.push(`/escalas/${scheduleId}?versao=${versionId}&dia=${dayId}`);
  }

  return (
    <div className="schedule-calendar rounded-lg border border-border bg-card p-3 text-foreground">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, classicThemePlugin]}
        initialView="dayGridMonth"
        initialDate={periodStart}
        validRange={{ start: periodStart, end: calendarEnd }}
        locale={ptBrLocale}
        headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek" }}
        height="auto"
        allDayText="Dia"
        nowIndicator
        slotMinTime="05:00:00"
        eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
        events={events.map((event) => ({
          id: event.id,
          title: event.title,
          start: event.start,
          end: event.end ?? undefined,
          allDay: event.allDay,
          backgroundColor: colors[event.kind],
          borderColor: colors[event.kind],
          extendedProps: { dayId: event.dayId },
        }))}
        dateClick={(info) => openDay(dates[info.dateStr.slice(0, 10)])}
        eventClick={(info) => {
          info.jsEvent.preventDefault();
          openDay(info.event.extendedProps.dayId as string);
        }}
      />
    </div>
  );
}
