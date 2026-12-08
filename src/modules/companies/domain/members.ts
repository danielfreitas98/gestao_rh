import type { OrgRole } from "@/modules/companies/domain/access";

export type OrganizationMember = {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string | null;
  role: OrgRole;
  status: string;
};

export type PendingInvite = {
  id: string;
  email: string;
  role: OrgRole;
  expiresAt: string;
};
