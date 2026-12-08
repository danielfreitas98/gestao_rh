export const orgRoles = ["company_admin", "hr_manager", "hr_analyst", "viewer"] as const;

export type OrgRole = (typeof orgRoles)[number];

export const roleLabels: Record<OrgRole, string> = {
  company_admin: "Administrador",
  hr_manager: "Gestor de RH",
  hr_analyst: "Analista de RH",
  viewer: "Visualizador",
};

export function isOrgRole(value: string): value is OrgRole {
  return (orgRoles as readonly string[]).includes(value);
}

export function permissionsFor(role: OrgRole) {
  const editStructure = role === "company_admin" || role === "hr_manager";
  const editEmployees = editStructure || role === "hr_analyst";
  return {
    editStructure,
    editEmployees,
    readSensitive: editEmployees,
    changeStatus: editStructure,
    importEmployees: editEmployees,
    editScheduleDraft: editEmployees,
    publishSchedule: editStructure,
    manageMembers: editStructure,
    adoptRules: editStructure,
    runCompliance: editEmployees,
    runSimulation: editStructure,
  };
}

export type OrgPermissions = ReturnType<typeof permissionsFor>;
