import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { describeParameters } from "@/modules/compliance/domain/bundle";
import { ec141VersionIds, isEc141Version } from "@/modules/compliance/domain/ec141";
import { analyze, type AdoptedRule, type AnalysisAssignment, type AnalysisInput } from "@/modules/compliance/domain/engine";
import { statutoryAdoptions, withStatute } from "@/modules/compliance/domain/statute";
import { legalMeterCodes, type LegalMeterCode } from "@/modules/compliance/domain/parameters";
import type { CatalogRule, OccurrenceView } from "@/modules/compliance/domain/view";

type Client = Awaited<ReturnType<typeof createClient>>;
type Embedded<T> = T | T[] | null;

function one<T>(value: Embedded<T>) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export function isComplianceSchemaMissing(error: { code?: string } | null) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202" || error.code === "42883";
}

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export async function loadComplianceHome(supabase: Client, organizationId: string) {
  const [rules, adoptions, holidays, establishments, versions, analyses] = await Promise.all([
    supabase
      .from("legal_rule_versions")
      .select("id, parameters, legal_basis, approval_status, valid_from, valid_to, legal_rules(code, name, organization_id)")
      .in("id", [...ec141VersionIds]),
    supabase.from("organization_rule_adoptions").select("rule_version_id, severity, status").eq("organization_id", organizationId).eq("status", "active"),
    supabase.from("holidays").select("id, holiday_date, name, establishment_id").eq("organization_id", organizationId).order("holiday_date").limit(80),
    supabase.from("establishments").select("id, name").eq("organization_id", organizationId).order("name"),
    supabase
      .from("schedule_versions")
      .select("id, version_number, status, period_start, period_end, schedules!inner(name, organization_id)")
      .eq("schedules.organization_id", organizationId)
      .order("period_start", { ascending: false })
      .limit(40),
    supabase
      .from("compliance_analyses")
      .select("id, status, created_at, schedule_versions(version_number, schedules(name))")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const firstError = [rules.error, adoptions.error, holidays.error, establishments.error, versions.error, analyses.error].find(Boolean) ?? null;
  if (isComplianceSchemaMissing(firstError)) return { missing: true as const };
  if (firstError) return { missing: false as const, failed: true as const };

  const adopted = new Map((adoptions.data ?? []).map((row) => [row.rule_version_id as string, row.severity as string]));
  const catalog: CatalogRule[] = [];
  for (const row of rules.data ?? []) {
    const rule = one(row.legal_rules as Embedded<{ code: string; name: string; organization_id: string | null }>);
    if (!rule || rule.organization_id || !isEc141Version(row.id as string)) continue;
    if (!(legalMeterCodes as readonly string[]).includes(rule.code)) continue;
    catalog.push({
      versionId: row.id as string,
      code: rule.code,
      name: rule.name,
      basis: row.legal_basis as string,
      parameters: describeParameters(row.parameters),
      validFrom: String(row.valid_from).slice(0, 10),
      validTo: row.valid_to ? String(row.valid_to).slice(0, 10) : null,
      adopted: adopted.has(row.id as string),
      severity: adopted.get(row.id as string) ?? null,
    });
  }
  catalog.sort((left, right) => {
    const byCode = legalMeterCodes.indexOf(left.code as LegalMeterCode) - legalMeterCodes.indexOf(right.code as LegalMeterCode);
    if (byCode !== 0) return byCode;
    return left.validFrom.localeCompare(right.validFrom);
  });
  const present = new Set(catalog.map((rule) => rule.versionId));

  const establishmentNames = new Map((establishments.data ?? []).map((row) => [row.id as string, row.name as string]));
  return {
    missing: false as const,
    failed: false as const,
    catalog,
    phasesReady: ec141VersionIds.slice(0, 3).every((id) => present.has(id)),
    dailyReady: present.has(ec141VersionIds[3]),
    holidays: (holidays.data ?? []).map((row) => ({
      id: row.id as string,
      date: String(row.holiday_date).slice(0, 10),
      name: row.name as string,
      establishmentName: row.establishment_id ? establishmentNames.get(row.establishment_id as string) ?? "Estabelecimento" : "Toda a empresa",
    })),
    establishments: (establishments.data ?? []).map((row) => ({ id: row.id as string, name: row.name as string })),
    versions: (versions.data ?? []).map((row) => {
      const schedule = one(row.schedules as Embedded<{ name: string }>);
      const status = row.status === "published" ? "publicada" : "rascunho";
      return {
        id: row.id as string,
        label: `${schedule?.name ?? "Escala"} · versão ${row.version_number} ${status} · ${String(row.period_start).slice(0, 10)}`,
      };
    }),
    analyses: (analyses.data ?? []).map((row) => {
      const version = one(row.schedule_versions as Embedded<{ version_number: number; schedules: Embedded<{ name: string }> }>);
      const schedule = version ? one(version.schedules) : null;
      return {
        id: row.id as string,
        label: `${schedule?.name ?? "Escala"} · versão ${version?.version_number ?? "—"} · ${row.status === "failed" ? "falhou" : "concluída"}`,
        status: row.status as string,
        when: row.created_at ? when.format(new Date(row.created_at as string)) : "—",
      };
    }),
  };
}

export async function readAnalysisInput(supabase: Client, organizationId: string, versionId: string) {
  const version = await supabase
    .from("schedule_versions")
    .select("id, organization_id, period_start, period_end, time_zone, schedules!inner(establishment_id)")
    .eq("id", versionId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (version.error) return { error: version.error, input: null, periodStart: "", periodEnd: "" };
  if (!version.data) return { error: { message: "outside the organization" }, input: null, periodStart: "", periodEnd: "" };

  const schedule = one(version.data.schedules as Embedded<{ establishment_id: string }>);
  const [assignments, adoptions, holidays, contracts] = await Promise.all([
    supabase
      .from("schedule_assignments")
      .select("employee_id, starts_at, ends_at, employees(name), schedule_days(shift_definitions(break_minutes))")
      .eq("schedule_version_id", versionId),
    supabase
      .from("organization_rule_adoptions")
      .select("severity, parameter_overrides, legal_rule_versions!inner(id, valid_from, valid_to, parameters, legal_basis, priority, legal_rules(code, name))")
      .eq("organization_id", organizationId)
      .eq("status", "active"),
    supabase.from("holidays").select("holiday_date, establishment_id").eq("organization_id", organizationId),
    supabase.from("employee_contracts").select("employee_id, weekly_minutes, valid_from, valid_to").eq("organization_id", organizationId),
  ]);
  const error = assignments.error ?? adoptions.error ?? holidays.error ?? contracts.error;
  if (error) return { error, input: null, periodStart: "", periodEnd: "" };

  const input: AnalysisInput = {
    timeZone: version.data.time_zone as string,
    periodStart: String(version.data.period_start).slice(0, 10),
    periodEnd: String(version.data.period_end).slice(0, 10),
    establishmentId: schedule?.establishment_id ?? "",
    assignments: (assignments.data ?? []).map((row) => {
      const employee = one(row.employees as Embedded<{ name: string }>);
      const day = one(row.schedule_days as Embedded<{ shift_definitions: Embedded<{ break_minutes: number | null }> }>);
      const shift = day ? one(day.shift_definitions) : null;
      return {
        employeeId: row.employee_id as string,
        employeeName: employee?.name ?? "Funcionário",
        startsAt: row.starts_at as string,
        endsAt: row.ends_at as string,
        breakMinutes: shift?.break_minutes ?? null,
      } satisfies AnalysisAssignment;
    }),
    adoptions: (adoptions.data ?? []).flatMap((row) => {
      const ruleVersion = one(row.legal_rule_versions as Embedded<{
        id: string;
        valid_from: string;
        valid_to: string | null;
        parameters: unknown;
        legal_basis: string;
        priority: number;
        legal_rules: Embedded<{ code: string; name: string }>;
      }>);
      const rule = ruleVersion ? one(ruleVersion.legal_rules) : null;
      if (!ruleVersion || !rule) return [];
      const adopted: AdoptedRule = {
        ruleVersionId: ruleVersion.id,
        code: rule.code,
        name: rule.name,
        legalBasis: ruleVersion.legal_basis,
        validFrom: String(ruleVersion.valid_from).slice(0, 10),
        validTo: ruleVersion.valid_to ? String(ruleVersion.valid_to).slice(0, 10) : null,
        priority: ruleVersion.priority,
        severity: row.severity as AdoptedRule["severity"],
        parameters: ruleVersion.parameters,
        overrides: row.parameter_overrides,
      };
      return [adopted];
    }),
    holidays: (holidays.data ?? []).map((row) => ({
      date: String(row.holiday_date).slice(0, 10),
      establishmentId: (row.establishment_id as string | null) ?? null,
    })),
    contracts: (contracts.data ?? []).map((row) => ({
      employeeId: row.employee_id as string,
      weeklyMinutes: row.weekly_minutes as number,
      validFrom: String(row.valid_from).slice(0, 10),
      validTo: row.valid_to ? String(row.valid_to).slice(0, 10) : null,
    })),
  };

  return { error: null, input, periodStart: input.periodStart, periodEnd: input.periodEnd };
}

export async function loadActiveAdoptions(supabase: Client, organizationId: string) {
  const adoptions = await supabase
    .from("organization_rule_adoptions")
    .select("severity, parameter_overrides, legal_rule_versions!inner(id, valid_from, valid_to, parameters, legal_basis, priority, legal_rules(code, name))")
    .eq("organization_id", organizationId)
    .eq("status", "active");
  if (isComplianceSchemaMissing(adoptions.error)) return { missing: true as const };
  if (adoptions.error || !adoptions.data) return { failed: true as const };
  return {
    adoptions: adoptions.data.flatMap((row) => {
      const ruleVersion = one(row.legal_rule_versions as Embedded<{
        id: string;
        valid_from: string;
        valid_to: string | null;
        parameters: unknown;
        legal_basis: string;
        priority: number;
        legal_rules: Embedded<{ code: string; name: string }>;
      }>);
      const rule = ruleVersion ? one(ruleVersion.legal_rules) : null;
      if (!ruleVersion || !rule) return [];
      const adopted: AdoptedRule = {
        ruleVersionId: ruleVersion.id,
        code: rule.code,
        name: rule.name,
        legalBasis: ruleVersion.legal_basis,
        validFrom: String(ruleVersion.valid_from).slice(0, 10),
        validTo: ruleVersion.valid_to ? String(ruleVersion.valid_to).slice(0, 10) : null,
        priority: ruleVersion.priority,
        severity: row.severity as AdoptedRule["severity"],
        parameters: ruleVersion.parameters,
        overrides: row.parameter_overrides,
      };
      return [adopted];
    }),
  };
}

export async function loadAnalysis(supabase: Client, organizationId: string, analysisId: string) {
  const analysis = await supabase
    .from("compliance_analyses")
    .select("id, status, summary, period_start, period_end, rules_as_of, schedule_versions(version_number, schedules(name))")
    .eq("id", analysisId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (analysis.error) return { missing: isComplianceSchemaMissing(analysis.error), failed: !isComplianceSchemaMissing(analysis.error), analysis: null, occurrences: [] as OccurrenceView[] };
  if (!analysis.data) return { missing: false, failed: false, analysis: null, occurrences: [] as OccurrenceView[] };

  const occurrences = await supabase
    .from("compliance_occurrences")
    .select("id, employee_id, work_date, class, severity, code, message, measured, employees(name)")
    .eq("analysis_id", analysisId)
    .order("work_date", { ascending: true })
    .limit(5000);
  if (occurrences.error) return { missing: isComplianceSchemaMissing(occurrences.error), failed: true, analysis: null, occurrences: [] as OccurrenceView[] };

  const version = one(analysis.data.schedule_versions as Embedded<{ version_number: number; schedules: Embedded<{ name: string }> }>);
  const schedule = version ? one(version.schedules) : null;
  return {
    missing: false,
    failed: false,
    analysis: {
      id: analysis.data.id as string,
      status: analysis.data.status as string,
      summary: analysis.data.summary,
      period: `${String(analysis.data.period_start).slice(0, 10)} – ${String(analysis.data.period_end).slice(0, 10)}`,
      rulesAsOf: String(analysis.data.rules_as_of).slice(0, 10),
      title: `${schedule?.name ?? "Escala"} · versão ${version?.version_number ?? "—"}`,
      truncated: (occurrences.data ?? []).length >= 5000,
    },
    occurrences: (occurrences.data ?? []).map((row) => {
      const employee = one(row.employees as Embedded<{ name: string }>);
      return {
        id: row.id as string,
        employeeName: employee?.name ?? "Empresa",
        workDate: row.work_date ? String(row.work_date).slice(0, 10) : "—",
        classCode: row.class as string,
        severityCode: row.severity as string,
        code: row.code as string,
        message: row.message as string,
        measured: measuredText(row.measured),
      };
    }),
  };
}

export async function loadPublishedReadings(supabase: Client, organizationId: string) {
  const versions = await supabase
    .from("schedule_versions")
    .select("id, period_start, period_end, version_number, schedules!inner(name, organization_id)")
    .eq("organization_id", organizationId)
    .eq("status", "published")
    .order("period_start", { ascending: false })
    .limit(12);
  if (versions.error) {
    return { missing: isComplianceSchemaMissing(versions.error), failed: !isComplianceSchemaMissing(versions.error), readings: [] as PublishedReading[] };
  }

  const readings: PublishedReading[] = [];
  for (const row of versions.data ?? []) {
    const schedule = one(row.schedules as Embedded<{ name: string }>);
    const loaded = await readAnalysisInput(supabase, organizationId, row.id as string);
    if (loaded.error || !loaded.input) {
      readings.push({
        id: row.id as string,
        title: `${schedule?.name ?? "Escala"} · versão ${row.version_number}`,
        period: `${String(row.period_start).slice(0, 10)} – ${String(row.period_end).slice(0, 10)}`,
        failed: true,
        laborCount: 0,
        occurrences: [],
      });
      continue;
    }
    const result = analyze(withStatute(loaded.input));
    readings.push({
      id: row.id as string,
      title: `${schedule?.name ?? "Escala"} · versão ${row.version_number}`,
      period: `${loaded.input.periodStart} – ${loaded.input.periodEnd}`,
      failed: !result.ok,
      laborCount: result.ok ? result.occurrences.filter((item) => item.class === "labor_rule" || item.class === "contract" || item.class === "allocation").length : 0,
      occurrences: result.ok
        ? result.occurrences.slice(0, 200).map((item, index) => ({
            id: `${row.id}-${index}`,
            employeeName: item.employeeName ?? "Empresa",
            workDate: item.workDate ?? "—",
            classCode: item.class,
            severityCode: item.severity,
            code: item.code,
            message: item.message,
            measured: measuredText(item.measured),
          }))
        : [],
    });
  }
  return { missing: false, failed: false, readings };
}

export function statuteRows() {
  return statutoryAdoptions().map((rule) => ({
    versionId: rule.ruleVersionId,
    code: rule.code,
    name: rule.name,
    basis: rule.legalBasis,
    parameters: describeParameters(rule.parameters),
    validFrom: rule.validFrom,
    validTo: rule.validTo,
  }));
}

export type PublishedReading = {
  id: string;
  title: string;
  period: string;
  failed: boolean;
  laborCount: number;
  occurrences: OccurrenceView[];
};

function measuredText(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  return Object.entries(value as Record<string, unknown>)
    .map(([key, item]) => `${key}: ${String(item)}`)
    .join(", ");
}
