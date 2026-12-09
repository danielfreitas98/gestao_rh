import { Temporal } from "temporal-polyfill";
import { describe, expect, it } from "vitest";
import { constitutionalInput } from "@/modules/compliance/domain/ec141";
import { analyze, type AdoptedRule, type AnalysisAssignment, type AnalysisInput } from "@/modules/compliance/domain/engine";
import { nationalHolidayDates, withStatute } from "@/modules/compliance/domain/statute";
import { meterLabels, type LegalMeterCode } from "@/modules/compliance/domain/parameters";

const zone = "America/Sao_Paulo";

function at(date: string, hour: number, minute = 0) {
  const [year, month, day] = date.split("-").map(Number);
  return Temporal.ZonedDateTime.from({ timeZone: zone, year, month, day, hour, minute }).toInstant().toString();
}

function adoption(code: LegalMeterCode, parameters: object, extra: Partial<AdoptedRule> = {}): AdoptedRule {
  return {
    ruleVersionId: extra.ruleVersionId ?? code,
    code,
    name: extra.name ?? meterLabels[code],
    legalBasis: extra.legalBasis ?? `Base de ${code}`,
    validFrom: extra.validFrom ?? "1943-05-01",
    validTo: extra.validTo ?? null,
    priority: extra.priority ?? 100,
    severity: extra.severity ?? "critical",
    parameters: extra.parameters ?? parameters,
    overrides: extra.overrides ?? {},
  };
}

function shift(
  startDate: string,
  startHour: number,
  endDate: string,
  endHour: number,
  breakMinutes: number | null = 0,
  startMinute = 0,
  endMinute = 0,
): AnalysisAssignment {
  return {
    employeeId: "ana",
    employeeName: "Ana",
    startsAt: at(startDate, startHour, startMinute),
    endsAt: at(endDate, endHour, endMinute),
    breakMinutes,
  };
}

function input(partial: Partial<AnalysisInput>): AnalysisInput {
  return {
    timeZone: zone,
    periodStart: "2026-06-14",
    periodEnd: "2026-06-20",
    assignments: [],
    adoptions: [],
    holidays: [],
    establishmentId: "est",
    contracts: [],
    ...partial,
  };
}

function codes(result: ReturnType<typeof analyze>, code: string, kind: string) {
  if (!result.ok) return [];
  return result.occurrences.filter((item) => item.code === code && item.class === kind);
}

describe("motor de conformidade", () => {
  it("marca a janela noturna sem proibir o turno", () => {
    const result = analyze(
      input({
        periodStart: "2026-06-15",
        periodEnd: "2026-06-16",
        assignments: [shift("2026-06-15", 19, "2026-06-16", 7)],
        adoptions: [
          adoption("night_work_window", { startMinute: 22 * 60, endMinute: 5 * 60, flagAboveMinutes: 0 }, { severity: "attention" }),
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const nights = codes(result, "night_work_window", "labor_rule");
    expect(nights.map((item) => item.measured.nightMinutes)).toEqual([120, 300]);
    expect(nights.reduce((sum, item) => sum + Number(item.measured.nightMinutes), 0)).toBe(420);
  });

  it("repete o mesmo resultado para a mesma entrada", () => {
    const sample = input({
      assignments: [shift("2026-06-15", 8, "2026-06-15", 17, 60), shift("2026-06-16", 8, "2026-06-16", 17, 60)],
      adoptions: [adoption("daily_work_minutes", { maxMinutes: 480 })],
    });
    expect(analyze(sample)).toEqual(analyze(sample));
  });

  it("não cria ocorrência trabalhista sem adoção", () => {
    const result = analyze(
      input({
        assignments: [shift("2026-06-15", 8, "2026-06-15", 18)],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.occurrences.some((item) => item.class === "labor_rule")).toBe(false);
    expect(result.occurrences.some((item) => item.class === "parameterization" && item.code === "daily_work_minutes")).toBe(true);
  });

  it("troca o teto na data de vigência sem conflito de adoção", () => {
    const result = analyze(
      input({
        periodStart: "2026-06-10",
        periodEnd: "2026-06-11",
        assignments: [
          shift("2026-06-10", 8, "2026-06-10", 15, 0, 0, 30),
          shift("2026-06-11", 8, "2026-06-11", 15, 0, 0, 30),
        ],
        adoptions: [
          adoption("daily_work_minutes", { maxMinutes: 480 }, { ruleVersionId: "old", validTo: "2026-06-10" }),
          adoption("daily_work_minutes", { maxMinutes: 400 }, { ruleVersionId: "new", validFrom: "2026-06-11" }),
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const hits = codes(result, "daily_work_minutes", "labor_rule");
    expect(hits.map((item) => item.workDate)).toEqual(["2026-06-11"]);
    expect(result.occurrences.some((item) => item.class === "adoption_conflict")).toBe(false);
  });

  it("trata sobreposição como alocação mesmo sem regra adotada", () => {
    const result = analyze(
      input({
        assignments: [shift("2026-06-15", 8, "2026-06-15", 17), shift("2026-06-15", 16, "2026-06-15", 20)],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(codes(result, "schedule_overlap", "allocation").every((item) => item.severity === "critical")).toBe(true);
    expect(codes(result, "schedule_overlap", "allocation").length).toBeGreaterThan(0);
    expect(result.occurrences.some((item) => item.class === "labor_rule")).toBe(false);
  });

  it("não escolhe uma regra quando a prioridade empata", () => {
    const result = analyze(
      input({
        periodStart: "2026-06-15",
        periodEnd: "2026-06-15",
        assignments: [shift("2026-06-15", 8, "2026-06-15", 16, 0, 0, 20)],
        adoptions: [
          adoption("daily_work_minutes", { maxMinutes: 400 }, { ruleVersionId: "a" }),
          adoption("daily_work_minutes", { maxMinutes: 500 }, { ruleVersionId: "b" }),
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(codes(result, "daily_work_minutes", "adoption_conflict").length).toBeGreaterThan(0);
    expect(codes(result, "daily_work_minutes", "labor_rule")).toEqual([]);
  });

  it("falha a análise inteira quando o parâmetro é inválido", () => {
    const result = analyze(
      input({
        adoptions: [adoption("daily_work_minutes", { maxMinutes: -1 }, { name: "Jornada diária" })],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("Jornada diária");
    expect(result.message).toContain("Nenhuma ocorrência foi gravada");
  });

  it("marca domingo condicional e descanso semanal curto", () => {
    const days = ["2026-06-14", "2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-19", "2026-06-20"];
    const result = analyze(
      input({
        assignments: days.map((date) => shift(date, 8, date, 20)),
        adoptions: [
          adoption("sunday_work", { policy: "conditional" }, { severity: "attention" }),
          adoption("weekly_rest", { minimumHours: 24, weekStartWeekday: 0 }, { severity: "attention" }),
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(codes(result, "sunday_work", "labor_rule").map((item) => item.message).join(" ")).toContain("pede revisão");
    expect(codes(result, "weekly_rest", "labor_rule").length).toBeGreaterThan(0);
  });

  it("compara o contrato só na semana medida e só quando ela passa da carga", () => {
    const week = ["2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-19"].map((date) =>
      shift(date, 8, date, 17, 60),
    );
    const adopted = [
      adoption("weekly_work_minutes", { maxMinutes: 2640, weekStartWeekday: 0 }, { severity: "critical" }),
    ];
    const over = analyze(
      input({
        assignments: week,
        adoptions: adopted,
        contracts: [{ employeeId: "ana", weeklyMinutes: 2000, validFrom: "2026-01-01", validTo: null }],
      }),
    );
    const exact = analyze(
      input({
        assignments: week,
        adoptions: adopted,
        contracts: [{ employeeId: "ana", weeklyMinutes: 2400, validFrom: "2026-01-01", validTo: null }],
      }),
    );
    const unknown = analyze(
      input({
        assignments: week.map((item) => ({ ...item, breakMinutes: null })),
        adoptions: adopted,
        contracts: [{ employeeId: "ana", weeklyMinutes: 2000, validFrom: "2026-01-01", validTo: null }],
      }),
    );
    expect(over.ok && exact.ok && unknown.ok).toBe(true);
    if (!over.ok || !exact.ok || !unknown.ok) return;
    expect(codes(over, "contract_weekly_divergence", "contract")).toHaveLength(1);
    expect(codes(exact, "contract_weekly_divergence", "contract")).toHaveLength(0);
    expect(codes(unknown, "contract_weekly_divergence", "contract")).toHaveLength(0);
    expect(unknown.occurrences.some((item) => item.code === "intra_shift_break" && item.class === "parameterization")).toBe(true);
    expect(unknown.occurrences.some((item) => item.class === "labor_rule" && item.code === "weekly_work_minutes")).toBe(false);
  });

  it("acusa descanso entre jornadas abaixo do parâmetro adotado", () => {
    const result = analyze(
      input({
        periodStart: "2026-06-15",
        periodEnd: "2026-06-15",
        assignments: [shift("2026-06-15", 8, "2026-06-15", 12), shift("2026-06-15", 13, "2026-06-15", 17)],
        adoptions: [adoption("inter_shift_rest", { minimumMinutes: 660 })],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(codes(result, "inter_shift_rest", "labor_rule")[0]?.measured.restMinutes).toBe(60);
  });

  it("não marca 480 minutos e marca o minuto seguinte", () => {
    const onLimit = analyze(
      input({
        periodStart: "2026-06-15",
        periodEnd: "2026-06-15",
        assignments: [shift("2026-06-15", 8, "2026-06-15", 17, 60)],
        adoptions: [adoption("daily_work_minutes", { maxMinutes: 480 })],
      }),
    );
    const over = analyze(
      input({
        periodStart: "2026-06-15",
        periodEnd: "2026-06-15",
        assignments: [shift("2026-06-15", 8, "2026-06-15", 17, 59)],
        adoptions: [adoption("daily_work_minutes", { maxMinutes: 480 })],
      }),
    );
    expect(onLimit.ok && over.ok).toBe(true);
    if (!onLimit.ok || !over.ok) return;
    expect(codes(onLimit, "daily_work_minutes", "labor_rule")).toHaveLength(0);
    expect(codes(over, "daily_work_minutes", "labor_rule")).toHaveLength(1);
  });

  it("não inventa jornada diária quando o intervalo não foi informado", () => {
    const result = analyze(
      input({
        periodStart: "2026-06-15",
        periodEnd: "2026-06-15",
        assignments: [shift("2026-06-15", 8, "2026-06-15", 17, null)],
        adoptions: [adoption("daily_work_minutes", { maxMinutes: 480 })],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(codes(result, "daily_work_minutes", "labor_rule")).toHaveLength(0);
    expect(result.occurrences.some((item) => item.message.includes("Intervalo não informado"))).toBe(true);
  });

  it("exige dois descansos na fase nova e mantém o teto semanal da prioridade vigente", () => {
    const week = {
      periodStart: "2026-12-20",
      periodEnd: "2026-12-26",
    };
    const weekly = [
      adoption("weekly_work_minutes", { maxMinutes: 2640, weekStartWeekday: 0 }, { priority: 100, severity: "critical" }),
      adoption(
        "weekly_work_minutes",
        { maxMinutes: 2520, weekStartWeekday: 0 },
        { priority: 200, severity: "critical", validFrom: "2026-12-16", validTo: "2027-12-15", ruleVersionId: "fase-42" },
      ),
    ];
    const rest = adoption(
      "weekly_rest",
      { minimumHours: 24, weekStartWeekday: 0, minimumDays: 2 },
      { severity: "attention", validFrom: "2026-12-16", priority: 200 },
    );
    const sixByOne = analyze(
      input({
        ...week,
        assignments: ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"].map((date) =>
          shift(date, 8, date, 17, 60),
        ),
        adoptions: [...weekly, rest],
      }),
    );
    const fiveByTwo = analyze(
      input({
        ...week,
        assignments: ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"].map((date) =>
          shift(date, 8, date, 17, 60),
        ),
        adoptions: [...weekly, rest],
      }),
    );
    expect(sixByOne.ok && fiveByTwo.ok).toBe(true);
    if (!sixByOne.ok || !fiveByTwo.ok) return;
    expect(codes(sixByOne, "weekly_rest", "adoption_conflict")).toHaveLength(0);
    expect(codes(sixByOne, "weekly_rest", "labor_rule").some((item) => item.measured.restDays === 1)).toBe(true);
    expect(codes(sixByOne, "weekly_work_minutes", "labor_rule").length).toBeGreaterThan(0);
    expect(codes(sixByOne, "weekly_work_minutes", "adoption_conflict")).toHaveLength(0);
    expect(codes(fiveByTwo, "weekly_rest", "labor_rule")).toHaveLength(0);
    expect(codes(fiveByTwo, "weekly_work_minutes", "labor_rule")).toHaveLength(0);
  });

  it("na leitura da EC 141 ignora o teto antigo e só mede as fases constitucionais", () => {
    const week = {
      periodStart: "2026-12-20",
      periodEnd: "2026-12-26",
    };
    const sixDays = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"].map((date) =>
      shift(date, 8, date, 17, 60),
    );
    const oldOnly = analyze(
      constitutionalInput(
        input({
          ...week,
          assignments: sixDays,
          adoptions: [
            adoption("weekly_work_minutes", { maxMinutes: 2640, weekStartWeekday: 0 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000012",
            }),
            adoption("night_work_window", { startMinute: 22 * 60, endMinute: 5 * 60, flagAboveMinutes: 0 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000018",
              severity: "attention",
            }),
          ],
        }),
      ),
    );
    expect(oldOnly.ok).toBe(true);
    if (!oldOnly.ok) return;
    expect(oldOnly.occurrences.some((item) => item.class === "labor_rule")).toBe(false);
    expect(
      oldOnly.occurrences
        .filter((item) => item.class === "parameterization" && item.code !== "contract_weekly_divergence")
        .map((item) => item.code)
        .sort(),
    ).toEqual(["daily_work_minutes", "weekly_rest", "weekly_work_minutes"]);

    const adopted = analyze(
      constitutionalInput(
        input({
          ...week,
          assignments: sixDays,
          adoptions: [
            adoption("weekly_work_minutes", { maxMinutes: 2640, weekStartWeekday: 0 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000012",
              priority: 100,
            }),
            adoption("weekly_work_minutes", { maxMinutes: 2520, weekStartWeekday: 0 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000021",
              priority: 200,
              validFrom: "2026-12-16",
              validTo: "2027-12-15",
            }),
            adoption("weekly_rest", { minimumHours: 24, weekStartWeekday: 0, minimumDays: 2 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000023",
              validFrom: "2026-12-16",
              severity: "attention",
            }),
            adoption("daily_work_minutes", { maxMinutes: 480 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000024",
              validFrom: "2026-12-16",
            }),
            adoption("consecutive_work_days", { maxDays: 6 }, {
              ruleVersionId: "11111111-1111-4111-8111-000000000019",
            }),
          ],
        }),
      ),
    );
    expect(adopted.ok).toBe(true);
    if (!adopted.ok) return;
    expect(codes(adopted, "weekly_work_minutes", "labor_rule").length).toBeGreaterThan(0);
    expect(codes(adopted, "weekly_rest", "labor_rule").some((item) => item.measured.restDays === 1)).toBe(true);
    expect(codes(adopted, "daily_work_minutes", "labor_rule")).toHaveLength(0);
    expect(adopted.occurrences.some((item) => item.code === "consecutive_work_days" || item.code === "night_work_window")).toBe(false);
  });

  it("aplica a CLT e a EC 141 pela data, com 8h24, intervalo e hora noturna reduzida", () => {
    expect(nationalHolidayDates("2026-04-01", "2026-04-03")).toContain("2026-04-03");
    const week = { periodStart: "2026-12-20", periodEnd: "2026-12-26" };
    const five = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"].map((date) =>
      shift(date, 8, date, 17, 60, 0, 24),
    );
    const onPhase = analyze(withStatute(input({ ...week, assignments: five })));
    expect(onPhase.ok).toBe(true);
    if (!onPhase.ok) return;
    expect(onPhase.occurrences.filter((item) => item.class === "labor_rule").map((item) => item.code)).not.toContain("daily_work_minutes");
    expect(onPhase.occurrences.filter((item) => item.class === "labor_rule").map((item) => item.code)).not.toContain("weekly_work_minutes");
    expect(onPhase.occurrences.filter((item) => item.class === "labor_rule").map((item) => item.code)).not.toContain("weekly_rest");

    const extra = analyze(
      withStatute(
        input({
          periodStart: "2026-12-21",
          periodEnd: "2026-12-21",
          assignments: [shift("2026-12-21", 8, "2026-12-21", 17, 60, 0, 30)],
        }),
      ),
    );
    expect(extra.ok).toBe(true);
    if (!extra.ok) return;
    expect(codes(extra, "daily_work_minutes", "labor_rule")[0]?.severity).toBe("attention");

    const night = analyze(
      withStatute(
        input({
          periodStart: "2026-06-15",
          periodEnd: "2026-06-16",
          assignments: [shift("2026-06-15", 22, "2026-06-16", 6)],
        }),
      ),
    );
    expect(night.ok).toBe(true);
    if (!night.ok) return;
    expect(codes(night, "daily_work_minutes", "labor_rule")[0]?.severity).toBe("attention");
    expect(codes(night, "daily_work_minutes", "labor_rule")[0]?.measured.workMinutes).toBe(540);

    const shortBreak = analyze(
      withStatute(
        input({
          periodStart: "2026-06-15",
          periodEnd: "2026-06-15",
          assignments: [shift("2026-06-15", 8, "2026-06-15", 14, 0)],
        }),
      ),
    );
    expect(shortBreak.ok).toBe(true);
    if (!shortBreak.ok) return;
    expect(codes(shortBreak, "intra_shift_break", "labor_rule")).toHaveLength(1);
  });
});
