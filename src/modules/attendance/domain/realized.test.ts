import { describe, expect, it } from "vitest";
import { analyze } from "@/modules/compliance/domain/engine";
import type { RealizedContext } from "@/modules/attendance/domain/realized";

const zone = "America/Sao_Paulo";

function base(realized: RealizedContext) {
  return analyze({
    timeZone: zone,
    periodStart: "2026-06-15",
    periodEnd: "2026-06-15",
    establishmentId: "estab",
    assignments: [
      {
        employeeId: "ana",
        employeeName: "Ana",
        startsAt: "2026-06-15T11:00:00.000Z",
        endsAt: "2026-06-15T20:00:00.000Z",
        breakMinutes: 60,
      },
    ],
    adoptions: [],
    holidays: [],
    contracts: [{ employeeId: "ana", weeklyMinutes: 480, validFrom: "2026-01-01", validTo: null }],
    realized,
  });
}

describe("escala contra marcação", () => {
  it("marca atraso e hora extra real sem usar um percentual da lei", () => {
    const result = base({
      lateToleranceMinutes: 10,
      blocks: [],
      punches: [
        { employeeId: "ana", recordedAt: "2026-06-15T11:20:00.000Z", markType: "in", approvalStatus: "aprovado" },
        { employeeId: "ana", recordedAt: "2026-06-15T21:00:00.000Z", markType: "out", approvalStatus: "aprovado" },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.occurrences.some((item) => item.code === "attendance_late" && item.class === "attendance")).toBe(true);
    const extra = result.occurrences.find((item) => item.code === "attendance_overtime" && item.class === "attendance");
    expect(extra?.measured.overtimeMinutes).toBe(100);
  });

  it("não gera falta quando o dia está em férias e não gera atraso sem tolerância informada", () => {
    const vacation = base({
      lateToleranceMinutes: 10,
      blocks: [{ employeeId: "ana", startsOn: "2026-06-15", endsOn: "2026-06-15" }],
      punches: [
        { employeeId: "ana", recordedAt: "2026-06-14T11:00:00.000Z", markType: "mark", approvalStatus: "aprovado" },
        { employeeId: "ana", recordedAt: "2026-06-16T11:00:00.000Z", markType: "mark", approvalStatus: "aprovado" },
      ],
    });
    expect(vacation.ok).toBe(true);
    if (!vacation.ok) return;
    expect(vacation.occurrences.some((item) => item.code === "attendance_absence")).toBe(false);

    const untolerated = base({
      lateToleranceMinutes: null,
      blocks: [],
      punches: [
        { employeeId: "ana", recordedAt: "2026-06-15T12:00:00.000Z", markType: "in", approvalStatus: "aprovado" },
        { employeeId: "ana", recordedAt: "2026-06-15T20:00:00.000Z", markType: "out", approvalStatus: "aprovado" },
      ],
    });
    expect(untolerated.ok).toBe(true);
    if (!untolerated.ok) return;
    expect(untolerated.occurrences.some((item) => item.class === "attendance" && item.code === "attendance_late")).toBe(false);
    expect(untolerated.occurrences.some((item) => item.code === "attendance_late" && item.class === "parameterization")).toBe(true);
  });

  it("trata o dia sem marcação como falta e deixa a marcação fora do raio pendente", () => {
    const result = base({
      lateToleranceMinutes: 5,
      blocks: [],
      punches: [{ employeeId: "ana", recordedAt: "2026-06-15T11:00:00.000Z", markType: "in", approvalStatus: "fora_do_raio" }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.occurrences.some((item) => item.code === "attendance_absence")).toBe(false);
    expect(result.occurrences.some((item) => item.code === "attendance_pending")).toBe(true);
  });
});
