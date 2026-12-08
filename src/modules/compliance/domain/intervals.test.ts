import { Temporal } from "temporal-polyfill";
import { describe, expect, it } from "vitest";
import { nightMinutesByDate, presenceByLocalDate } from "@/modules/compliance/domain/intervals";

const zone = "America/Sao_Paulo";

function at(date: string, hour: number, minute = 0) {
  const [year, month, day] = date.split("-").map(Number);
  return Temporal.ZonedDateTime.from({ timeZone: zone, year, month, day, hour, minute }).toInstant().toString();
}

describe("intervalos no fuso do estabelecimento", () => {
  it("divide o turno 19h–7h em 300 e 420 minutos e conta 420 na janela noturna", () => {
    const startsAt = at("2026-06-15", 19);
    const endsAt = at("2026-06-16", 7);
    expect(presenceByLocalDate(startsAt, endsAt, zone)).toEqual([
      { date: "2026-06-15", minutes: 300 },
      { date: "2026-06-16", minutes: 420 },
    ]);
    const night = nightMinutesByDate(startsAt, endsAt, zone, 22 * 60, 5 * 60);
    expect(night).toEqual([
      { date: "2026-06-15", minutes: 120 },
      { date: "2026-06-16", minutes: 300 },
    ]);
    expect(night.reduce((sum, part) => sum + part.minutes, 0)).toBe(420);
  });
});
