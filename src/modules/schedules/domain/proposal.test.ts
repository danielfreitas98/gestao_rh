import { describe, expect, it } from "vitest";
import type { AdoptedRule } from "@/modules/compliance/domain/engine";
import { proposeAutomaticSchedule, type ProposalEmployee } from "@/modules/schedules/domain/proposal";

const establishmentId = "estabelecimento-1";

function rule(code: string, parameters: object, extra: Partial<AdoptedRule> = {}): AdoptedRule {
  return {
    ruleVersionId: extra.ruleVersionId ?? code,
    code,
    name: extra.name ?? code,
    legalBasis: extra.legalBasis ?? code,
    validFrom: extra.validFrom ?? "1943-05-01",
    validTo: extra.validTo ?? null,
    priority: extra.priority ?? 100,
    severity: extra.severity ?? "critical",
    parameters,
    overrides: extra.overrides ?? {},
  };
}

function jornada(): AdoptedRule[] {
  return [
    rule("daily_work_minutes", { maxMinutes: 480 }),
    rule("weekly_work_minutes", { maxMinutes: 2520, weekStartWeekday: 0 }, { validFrom: "2026-12-16", validTo: "2027-12-15", priority: 200 }),
    rule("weekly_work_minutes", { maxMinutes: 2400, weekStartWeekday: 0 }, { validFrom: "2027-12-16", priority: 200, ruleVersionId: "semana-40" }),
    rule("intra_shift_break", { minimumMinutes: 60, appliesFromMinutes: 360 }),
    rule("inter_shift_rest", { minimumMinutes: 660 }),
    rule("weekly_rest", { minimumHours: 24, weekStartWeekday: 0, minimumDays: 2 }, { validFrom: "2026-12-16", priority: 200, severity: "attention" }),
  ];
}

function person(partial: Partial<ProposalEmployee> & Pick<ProposalEmployee, "id" | "name">): ProposalEmployee {
  return {
    status: "active",
    establishmentId,
    contract: { dailyMinutes: 480, weeklyMinutes: 2640, validFrom: "2026-01-01", validTo: null },
    windows: [],
    absences: [],
    ...partial,
  };
}

function propose(employees: ProposalEmployee[], extra: Partial<Parameters<typeof proposeAutomaticSchedule>[0]> = {}) {
  return proposeAutomaticSchedule({
    establishmentId,
    periodStart: "2026-12-21",
    periodEnd: "2026-12-27",
    startMinute: 8 * 60,
    adoptions: jornada(),
    employees,
    ...extra,
  });
}

describe("proposta automática 5x2", () => {
  it("aloca quem cabe no turno e deixa os demais de fora", () => {
    const result = propose([
      person({ id: "ana", name: "Ana" }),
      person({ id: "bruno", name: "Bruno", contract: null }),
      person({ id: "carla", name: "Carla", status: "leave" }),
      person({ id: "diego", name: "Diego", contract: { dailyMinutes: 360, weeklyMinutes: 1800, validFrom: "2026-01-01", validTo: null } }),
      person({
        id: "eva",
        name: "Eva",
        windows: [{ weekday: 1, startMinute: 8 * 60, endMinute: 12 * 60, validFrom: "2026-01-01", validTo: null }],
      }),
      person({ id: "fabia", name: "Fábia", absences: [{ startsOn: "2026-12-21", endsOn: "2026-12-21" }] }),
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pattern.type).toBe("weekly_5x2");
    if (result.value.pattern.type !== "weekly_5x2") return;
    expect(result.value.pattern.shift).toMatchObject({ startMinute: 480, endMinute: 900, breakMinutes: 60 });
    expect(result.value.generated.days.find((day) => day.workDate === "2026-12-26")?.kind).toBe("off");
    expect(result.value.generated.days.find((day) => day.workDate === "2026-12-27")?.kind).toBe("dsr");
    expect(result.value.assignments.filter((item) => item.employeeId === "ana").map((item) => item.workDate)).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
    ]);
    expect(result.value.assignments.filter((item) => item.employeeId === "fabia").map((item) => item.workDate)).toEqual([
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
    ]);
    expect(result.value.assignments.filter((item) => item.employeeId === "diego")).toHaveLength(5);
    expect(result.value.assignments.filter((item) => item.employeeId === "eva").map((item) => item.workDate)).toEqual([
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
    ]);
    expect(result.value.notice.salaryNote).toBe(true);
    expect(result.value.notice.shiftNote).toContain("menor contrato");
    expect(result.value.notice.excluded.map((item) => item.name)).toEqual(["Bruno", "Carla"]);
    expect(result.value.minimumRestMinutes).toBe(660);
  });

  it("recusa período sem regra e aceita turno noturno com 11 horas de descanso", () => {
    const early = propose([person({ id: "ana", name: "Ana" })], { periodStart: "2026-12-01", periodEnd: "2026-12-07" });
    const night = propose([person({ id: "ana", name: "Ana" })], { startMinute: 20 * 60 });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.message).toContain("Não há regra vigente");
    expect(night.ok).toBe(true);
    if (!night.ok) return;
    expect(night.value.pattern.type === "weekly_5x2" && night.value.pattern.shift.endMinute).toBe(300);
  });

  it("revez a semana inteira e mantém a cobertura pedida", () => {
    const people = ["Ana", "Bruno", "Carla", "Diego", "Eva", "Fábio", "Gina"].map((name, index) =>
      person({ id: `pessoa-${index}`, name, contract: { dailyMinutes: 480, weeklyMinutes: 2640, validFrom: "2026-01-01", validTo: null } }),
    );
    const result = propose(people, {
      periodStart: "2026-12-20",
      periodEnd: "2026-12-26",
      coverage: "all_days",
      minimumOnDuty: 5,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notice.coverageGaps).toEqual([]);
    expect(result.value.notice.sundayNote).toBe(true);
    const byPerson = new Map<string, number>();
    const byDate = new Map<string, number>();
    for (const item of result.value.assignments) {
      byPerson.set(item.employeeId, (byPerson.get(item.employeeId) ?? 0) + 1);
      byDate.set(item.workDate, (byDate.get(item.workDate) ?? 0) + 1);
    }
    expect([...byPerson.values()]).toEqual([5, 5, 5, 5, 5, 5, 5]);
    expect([...byDate.values()]).toEqual([5, 5, 5, 5, 5, 5, 5]);
  });
});
