export type AuditChange = {
  old: unknown;
  new: unknown;
};

const redactedFields = new Set([
  "union_id",
  "union_name",
  "sindicato",
  "health_reason",
  "reason",
  "diagnosis",
  "diagnostico",
  "cid",
  "medical_notes",
  "laudo",
  "atestado",
]);

export function redactAuditDiff(diff: Record<string, AuditChange>) {
  const next: Record<string, AuditChange & { redacted?: true }> = {};

  for (const [field, change] of Object.entries(diff)) {
    if (redactedFields.has(field)) {
      next[field] = { old: null, new: null, redacted: true };
      continue;
    }
    next[field] = change;
  }

  return next;
}
