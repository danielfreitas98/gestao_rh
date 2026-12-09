import { Temporal } from "temporal-polyfill";

function atMinute(date: Temporal.PlainDate, minuteOfDay: number, timeZone: string) {
  const extraDays = Math.floor(minuteOfDay / 1440);
  const clock = minuteOfDay % 1440;
  const day = date.add({ days: extraDays });
  return Temporal.ZonedDateTime.from({
    timeZone,
    year: day.year,
    month: day.month,
    day: day.day,
    hour: Math.floor(clock / 60),
    minute: clock % 60,
    second: 0,
  });
}

function minutesBetween(start: Temporal.ZonedDateTime, end: Temporal.ZonedDateTime) {
  if (Temporal.ZonedDateTime.compare(start, end) >= 0) return 0;
  return Math.round(start.until(end).total({ unit: "minute" }));
}

export function presenceByLocalDate(startsAt: string, endsAt: string, timeZone: string) {
  const start = Temporal.Instant.from(startsAt).toZonedDateTimeISO(timeZone);
  const end = Temporal.Instant.from(endsAt).toZonedDateTimeISO(timeZone);
  const parts: { date: string; minutes: number }[] = [];
  let cursor = start;
  while (Temporal.ZonedDateTime.compare(cursor, end) < 0) {
    const nextMidnight = atMinute(cursor.toPlainDate().add({ days: 1 }), 0, timeZone);
    const sliceEnd = Temporal.ZonedDateTime.compare(nextMidnight, end) < 0 ? nextMidnight : end;
    const minutes = minutesBetween(cursor, sliceEnd);
    if (minutes > 0) parts.push({ date: cursor.toPlainDate().toString(), minutes });
    cursor = sliceEnd;
  }
  return parts;
}

export function distributeBreak(parts: { date: string; minutes: number }[], breakMinutes: number) {
  const total = parts.reduce((sum, part) => sum + part.minutes, 0);
  let remaining = breakMinutes;
  return parts.map((part, index) => {
    const share =
      index === parts.length - 1 ? remaining : Math.min(remaining, Math.floor((breakMinutes * part.minutes) / Math.max(total, 1)));
    remaining -= share;
    return { date: part.date, presence: part.minutes, work: Math.max(0, part.minutes - share) };
  });
}

export function nightMinutesByDate(
  startsAt: string,
  endsAt: string,
  timeZone: string,
  windowStart: number,
  windowEnd: number,
) {
  const start = Temporal.Instant.from(startsAt).toZonedDateTimeISO(timeZone);
  const end = Temporal.Instant.from(endsAt).toZonedDateTimeISO(timeZone);
  const segments = windowEnd > windowStart ? [[windowStart, windowEnd]] : [[windowStart, 1440], [0, windowEnd]];
  const totals = new Map<string, number>();
  let date = start.toPlainDate();
  const last = end.toPlainDate();
  while (Temporal.PlainDate.compare(date, last) <= 0) {
    for (const [fromMinute, toMinute] of segments) {
      const from = atMinute(date, fromMinute, timeZone);
      const to = atMinute(date, toMinute, timeZone);
      const overlapStart = Temporal.ZonedDateTime.compare(start, from) > 0 ? start : from;
      const overlapEnd = Temporal.ZonedDateTime.compare(end, to) < 0 ? end : to;
      const minutes = minutesBetween(overlapStart, overlapEnd);
      if (minutes > 0) totals.set(date.toString(), (totals.get(date.toString()) ?? 0) + minutes);
    }
    date = date.add({ days: 1 });
  }
  return [...totals.entries()].map(([day, minutes]) => ({ date: day, minutes }));
}

export type RestGap = { startMs: number; endMs: number; minutes: number };

export function weeklyRestGaps(
  intervals: { startsAt: string; endsAt: string }[],
  weekStartIso: string,
  timeZone: string,
): RestGap[] {
  const weekStart = atMinute(Temporal.PlainDate.from(weekStartIso), 0, timeZone);
  const weekEnd = weekStart.add({ days: 7 });
  const startMs = weekStart.toInstant().epochMilliseconds;
  const endMs = weekEnd.toInstant().epochMilliseconds;
  const blocks = intervals
    .map((interval) => ({
      start: Math.max(startMs, Date.parse(interval.startsAt)),
      end: Math.min(endMs, Date.parse(interval.endsAt)),
    }))
    .filter((block) => block.end > block.start)
    .sort((left, right) => left.start - right.start);
  const merged: { start: number; end: number }[] = [];
  for (const block of blocks) {
    const last = merged.at(-1);
    if (!last || block.start > last.end) merged.push({ ...block });
    else last.end = Math.max(last.end, block.end);
  }
  const gaps: RestGap[] = [];
  let cursor = startMs;
  for (const block of merged) {
    if (block.start > cursor) gaps.push({ startMs: cursor, endMs: block.start, minutes: Math.round((block.start - cursor) / 60_000) });
    cursor = Math.max(cursor, block.end);
  }
  if (endMs > cursor) gaps.push({ startMs: cursor, endMs: endMs, minutes: Math.round((endMs - cursor) / 60_000) });
  return gaps;
}

export function restCoversDate(gaps: RestGap[], date: string, timeZone: string) {
  const start = atMinute(Temporal.PlainDate.from(date), 0, timeZone).toInstant().epochMilliseconds;
  const end = atMinute(Temporal.PlainDate.from(date).add({ days: 1 }), 0, timeZone).toInstant().epochMilliseconds;
  return gaps.some((gap) => gap.startMs <= start && gap.endMs >= end);
}

export function longestRestMinutes(
  intervals: { startsAt: string; endsAt: string }[],
  weekStartIso: string,
  timeZone: string,
) {
  return weeklyRestGaps(intervals, weekStartIso, timeZone).reduce((longest, gap) => Math.max(longest, gap.minutes), 0);
}
