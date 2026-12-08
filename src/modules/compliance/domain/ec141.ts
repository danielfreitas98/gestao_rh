import type { AnalysisInput } from "@/modules/compliance/domain/engine";
import type { LegalMeterCode } from "@/modules/compliance/domain/parameters";

export const ec141VersionIds = [
  "11111111-1111-4111-8111-000000000021",
  "11111111-1111-4111-8111-000000000022",
  "11111111-1111-4111-8111-000000000023",
  "11111111-1111-4111-8111-000000000024",
] as const;

export const ec141MeterCodes = ["daily_work_minutes", "weekly_work_minutes", "weekly_rest"] as const satisfies readonly LegalMeterCode[];

export function isEc141Version(versionId: string) {
  return (ec141VersionIds as readonly string[]).includes(versionId);
}

export function constitutionalInput(input: AnalysisInput): AnalysisInput {
  return {
    ...input,
    adoptions: input.adoptions.filter((rule) => isEc141Version(rule.ruleVersionId)),
    meters: ec141MeterCodes,
  };
}
