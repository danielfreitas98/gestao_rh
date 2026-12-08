import { describe, expect, it } from "vitest";
import type { AdoptedRule } from "@/modules/compliance/domain/engine";
import { meterLabels } from "@/modules/compliance/domain/parameters";
import {
  estimateCostCents,
  localShiftBounds,
  simulate,
  type BaselineAssignment,
  type SimulationInput,
} from "@/modules/simulations/domain/simulate";

const zone = "America/Sao_Paulo";

function rule(maxMinutes: number): AdoptedRule {
  return {
    ruleVersionId: "weekly",
    code: "weekly_work_minutes",
    name: meterLabels.weekly_work_minutes,
    legalBasis: "Teto semanal adotado no teste.",
    validFrom: "1943-05-01",
    validTo: null,
    priority: 100,
    severity: "critical",
    parameters: { maxMinutes, weekStartWeekday: 0 },
    overrides: {},
  };
}

function daily(maxMinutes: number): AdoptedRule {
  return {
    ruleVersionId: "daily",
    code: "daily_work_minutes",
    name: meterLabels.daily_work_minutes,
    legalBasis: "Teto diário adotado no teste.",
    validFrom: "1943-05-01",
    validTo: null,
    priority: 100,
    severity: "critical",
    parameters: { maxMinutes },
    overrides: {},
  };
}

function day(employeeId: string, date: string, start: number, end: number, breakMinutes: number | null): BaselineAssignment {
  const bounds = localShiftBounds(date, start, end, zone);
  return {
    employeeId,
    employeeName: "Ana",
    shiftKey: "turno",
    workDate: date,
    startsAt: bounds.startsAt,
    endsAt: bounds.endsAt,
    breakMinutes,
  };
}

function input(partial: Partial<SimulationInput>): SimulationInput {
  return {
    timeZone: zone,
    periodStart: "2026-06-15",
    periodEnd: "2026-06-15",
    establishmentId: "est",
    baseline: [],
    slots: [],
    edits: [],
    hires: [],
    adoptions: [],
    holidays: [],
    contracts: [],
    hourlyCents: 6000,
    overtimePercent: 50,
    ...partial,
  };
}

describe("simulador", () => {
  it("mantém o turno 19h–07h no fuso de São Paulo", () => {
    expect(localShiftBounds("2026-06-15", 19 * 60, 7 * 60, zone)).toEqual({
      startsAt: "2026-06-15T22:00:00Z",
      endsAt: "2026-06-16T10:00:00Z",
    });
  });

  it("não classifica hora extra sem teto adotado nem contrato", () => {
    const result = simulate(
      input({
        baseline: [day("ana", "2026-06-15", 8 * 60, 12 * 60, 0)],
        slots: [{ shiftKey: "turno", workDate: "2026-06-15" }],
        edits: [{ key: "turno", name: "Manhã", startMinute: 8 * 60, endMinute: 12 * 60, breakMinutes: 0, headcount: 1 }],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.simulated.overtimeMinutes).toBeNull();
    expect(result.summary.simulated.estimatedCostCents).toBe(estimateCostCents(240, 0, 6000, 50));
    expect(result.summary.simulated.note).toContain("Nenhuma hora foi classificada como extra");
  });

  it("projeta a hora extra acima do teto adotado e estima o custo com o percentual informado", () => {
    const dates = ["2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-19"];
    const result = simulate(
      input({
        periodStart: "2026-06-14",
        periodEnd: "2026-06-20",
        baseline: dates.map((date) => day("ana", date, 8 * 60, 17 * 60, 60)),
        slots: dates.map((date) => ({ shiftKey: "turno", workDate: date })),
        edits: [{ key: "turno", name: "Manhã", startMinute: 8 * 60, endMinute: 17 * 60, breakMinutes: 60, headcount: 1 }],
        adoptions: [rule(2000)],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.simulated.workMinutes).toBe(2400);
    expect(result.summary.simulated.overtimeMinutes).toBe(400);
    expect(result.summary.simulated.estimatedCostCents).toBe(260_000);
  });

  it("mostra a ocorrência nova e a cobertura da contratação sem alterar a escala de origem", () => {
    const baseline = [day("ana", "2026-06-15", 8 * 60, 12 * 60, 0)];
    const originalStart = baseline[0].startsAt;
    const result = simulate(
      input({
        baseline,
        slots: [{ shiftKey: "turno", workDate: "2026-06-15" }],
        edits: [{ key: "turno", name: "Manhã", startMinute: 8 * 60, endMinute: 18 * 60, breakMinutes: 0, headcount: 2 }],
        hires: [{ name: "Nova contratação", shiftKey: "turno" }],
        adoptions: [daily(480)],
      }),
    );
    expect(baseline[0].startsAt).toBe(originalStart);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.coverage).toMatchObject({ slots: 1, covered: 1 });
    expect(result.summary.baselineCoverage).toMatchObject({ slots: 1, covered: 0 });
    expect(result.summary.simulatedPeople).toBe(2);
    expect(result.added.some((item) => item.code === "daily_work_minutes" && item.class === "labor_rule")).toBe(true);
    expect(result.added.some((item) => item.employeeName === "Nova contratação")).toBe(true);
  });
});
