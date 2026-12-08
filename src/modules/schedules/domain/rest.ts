import { restMinutes } from "@/modules/schedules/domain/time";

export const initialRestMinutes = 660;

export type AssignmentInterval = {
  employeeId: string;
  startsAt: string;
  endsAt: string;
};

export type RestGap = {
  employeeId: string;
  previousEnd: string;
  nextStart: string;
  restMinutes: number;
  belowMinimum: boolean;
};

export function interjourneyGaps(assignments: AssignmentInterval[], minimumRestMinutes: number): RestGap[] {
  const sorted = [...assignments].sort(
    (left, right) => left.employeeId.localeCompare(right.employeeId) || left.startsAt.localeCompare(right.startsAt),
  );
  const gaps: RestGap[] = [];

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const next = sorted[index];
    if (previous.employeeId !== next.employeeId) continue;
    const minutes = restMinutes(previous.endsAt, next.startsAt);
    if (minutes <= 0) continue;
    gaps.push({
      employeeId: previous.employeeId,
      previousEnd: previous.endsAt,
      nextStart: next.startsAt,
      restMinutes: minutes,
      belowMinimum: minutes < minimumRestMinutes,
    });
  }

  return gaps;
}
