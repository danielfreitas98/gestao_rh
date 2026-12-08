export function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function addIsoDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const nextYear = utc.getUTCFullYear();
  const nextMonth = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(utc.getUTCDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

export function isoDaySpan(start: string, end: string) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const from = Date.UTC(startYear, startMonth - 1, startDay);
  const to = Date.UTC(endYear, endMonth - 1, endDay);
  return Math.round((to - from) / 86_400_000);
}

export function eachIsoDate(start: string, end: string) {
  const dates: string[] = [];
  const span = isoDaySpan(start, end);
  for (let index = 0; index <= span; index += 1) dates.push(addIsoDays(start, index));
  return dates;
}

export function weekdayIndex(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function clockToMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function minutesToClock(minutes: number) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function shiftCrossesMidnight(startMinute: number, endMinute: number) {
  return endMinute < startMinute;
}

export function shiftDurationMinutes(startMinute: number, endMinute: number) {
  if (endMinute === startMinute) return 0;
  if (endMinute > startMinute) return endMinute - startMinute;
  return 1440 - startMinute + endMinute;
}

export function restMinutes(previousEnd: string, nextStart: string) {
  return Math.round((Date.parse(nextStart) - Date.parse(previousEnd)) / 60_000);
}

export function formatDuration(minutes: number) {
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60);
  const rest = absolute % 60;
  const text = rest === 0 ? `${hours}h` : `${hours}h ${rest}min`;
  return minutes < 0 ? `-${text}` : text;
}
