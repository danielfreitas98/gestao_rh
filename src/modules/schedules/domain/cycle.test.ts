import { describe, expect, it } from "vitest";
import {
  generateScheduleDays,
  presetFourByThree,
  presetRotating,
  presetSixByOneCycle,
  presetSixByOneWeek,
} from "@/modules/schedules/domain/cycle";
import { interjourneyGaps } from "@/modules/schedules/domain/rest";
import { shiftCrossesMidnight, shiftDurationMinutes, weekdayIndex } from "@/modules/schedules/domain/time";

const period = { start: "2026-06-01", end: "2026-06-14" };

describe("gerador de ciclos", () => {
  it("monta 5x2 de segunda a sexta, com sábado de folga e domingo de DSR", () => {
    expect(weekdayIndex("2026-06-01")).toBe(1);
    const generated = generateScheduleDays(
      {
        type: "weekly_5x2",
        shift: { key: "turno", name: "Administrativo", startMinute: 8 * 60, endMinute: 17 * 60 },
      },
      period.start,
      period.end,
    );
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    const byDate = Object.fromEntries(generated.value.days.map((day) => [day.workDate, day.kind]));
    expect(byDate["2026-06-01"]).toBe("work");
    expect(byDate["2026-06-05"]).toBe("work");
    expect(byDate["2026-06-06"]).toBe("off");
    expect(byDate["2026-06-07"]).toBe("dsr");
    expect(byDate["2026-06-08"]).toBe("work");
  });

  it("alterna 12x36 e mantém o noturno como um turno de 12 horas", () => {
    const generated = generateScheduleDays(
      {
        type: "shift_12x36",
        shift: { key: "turno", name: "Noturno", startMinute: 19 * 60, endMinute: 7 * 60 },
      },
      "2026-06-01",
      "2026-06-04",
    );
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    expect(generated.value.days.map((day) => day.kind)).toEqual(["work", "off", "work", "off"]);
    expect(shiftCrossesMidnight(19 * 60, 7 * 60)).toBe(true);
    expect(shiftDurationMinutes(19 * 60, 7 * 60)).toBe(12 * 60);
  });

  it("marca o DSR do 6x1 no domingo e também no sétimo dia do ciclo", () => {
    const week = generateScheduleDays(presetSixByOneWeek(), period.start, period.end);
    const cycle = generateScheduleDays(presetSixByOneCycle(), period.start, period.end);
    expect(week.ok && cycle.ok).toBe(true);
    if (!week.ok || !cycle.ok) return;
    expect(week.value.days.find((day) => day.workDate === "2026-06-07")?.kind).toBe("dsr");
    expect(week.value.days.find((day) => day.workDate === "2026-06-01")?.kind).toBe("work");
    expect(cycle.value.days.find((day) => day.workDate === "2026-06-07")?.kind).toBe("dsr");
    expect(cycle.value.days.find((day) => day.workDate === "2026-06-08")?.kind).toBe("work");
  });

  it("monta 4x3 e o revezamento com manhã, tarde e noite", () => {
    const four = generateScheduleDays(presetFourByThree(), "2026-06-01", "2026-06-07");
    const rotating = generateScheduleDays(presetRotating(), "2026-06-01", "2026-06-16");
    expect(four.ok && rotating.ok).toBe(true);
    if (!four.ok || !rotating.ok) return;
    expect(four.value.days.map((day) => day.kind)).toEqual(["work", "work", "work", "work", "off", "off", "dsr"]);
    expect(rotating.value.days[0]?.shiftKey).toBe("manha");
    expect(rotating.value.days[4]?.kind).toBe("off");
    expect(rotating.value.days[5]?.shiftKey).toBe("tarde");
    expect(rotating.value.days[10]?.shiftKey).toBe("noite");
    expect(rotating.value.days[15]?.kind).toBe("dsr");
    const night = rotating.value.shifts.find((shift) => shift.key === "noite");
    expect(night && shiftCrossesMidnight(night.startMinute, night.endMinute)).toBe(true);
  });

  it("rejeita DSR em dia de trabalho e período sem trabalho", () => {
    const invalid = generateScheduleDays(
      {
        type: "fixed_shift",
        shift: { key: "turno", name: "Fixo", startMinute: 8 * 60, endMinute: 17 * 60 },
        weekdays: [1, 2, 3, 4, 5],
        dsrWeekday: 1,
      },
      period.start,
      period.end,
    );
    const weekend = generateScheduleDays(
      {
        type: "weekly_5x2",
        shift: { key: "turno", name: "Administrativo", startMinute: 8 * 60, endMinute: 17 * 60 },
      },
      "2026-06-06",
      "2026-06-07",
    );
    expect(invalid.ok).toBe(false);
    expect(weekend.ok).toBe(false);
  });
});

describe("descanso entre jornadas", () => {
  it("mede a folga depois de um noturno e aponta o que fica abaixo do parâmetro", () => {
    const gaps = interjourneyGaps(
      [
        {
          employeeId: "ana",
          startsAt: "2026-06-15T22:00:00.000Z",
          endsAt: "2026-06-16T10:00:00.000Z",
        },
        {
          employeeId: "ana",
          startsAt: "2026-06-16T11:00:00.000Z",
          endsAt: "2026-06-16T20:00:00.000Z",
        },
        {
          employeeId: "ana",
          startsAt: "2026-06-17T11:00:00.000Z",
          endsAt: "2026-06-17T20:00:00.000Z",
        },
      ],
      660,
    );

    expect(gaps.map((gap) => gap.restMinutes)).toEqual([60, 900]);
    expect(gaps.map((gap) => gap.belowMinimum)).toEqual([true, false]);
  });
});
