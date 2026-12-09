import "server-only";

import { createClient } from "@/lib/supabase/server";
import {
  isOrgRole,
  permissionsFor,
  type OrgPermissions,
  type OrgRole,
} from "@/modules/companies/domain/access";

export type OrganizationRecord = {
  id: string;
  legalName: string;
  tradeName: string | null;
  cnpj: string;
  cnae: string | null;
  street: string | null;
  streetNumber: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  status: string;
};

export type MembershipOption = {
  organizationId: string;
  role: OrgRole;
  legalName: string;
};

type ReadyWorkspace = {
  status: "ready";
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  organization: OrganizationRecord | null;
  role: OrgRole | null;
  permissions: OrgPermissions | null;
  memberships: MembershipOption[];
};

export type Workspace =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | ReadyWorkspace;

type OrganizationRow = {
  id: string;
  legal_name: string;
  trade_name: string | null;
  cnpj: string;
  cnae: string | null;
  street: string | null;
  street_number: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  status: string;
};

function asOrganization(value: OrganizationRow | OrganizationRow[] | null) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function toOrganization(row: OrganizationRow): OrganizationRecord {
  return {
    id: row.id,
    legalName: row.legal_name,
    tradeName: row.trade_name,
    cnpj: row.cnpj,
    cnae: row.cnae,
    street: row.street,
    streetNumber: row.street_number,
    district: row.district,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    status: row.status,
  };
}

export async function loadWorkspace(): Promise<Workspace> {
  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { status: "unauthenticated" };

  const userId = authData.user.id;
  await supabase.rpc("accept_pending_invites");
  const membershipQuery = await supabase
    .from("organization_users")
    .select(
      "organization_id, role, organizations(id, legal_name, trade_name, cnpj, cnae, street, street_number, district, city, state, postal_code, status)",
    )
    .eq("user_id", userId)
    .eq("status", "active");

  if (membershipQuery.error) return { status: "unavailable" };

  const memberships: MembershipOption[] = [];
  const organizations = new Map<string, OrganizationRecord>();

  for (const row of membershipQuery.data ?? []) {
    if (!isOrgRole(row.role)) continue;
    const organization = asOrganization(row.organizations as OrganizationRow | OrganizationRow[] | null);
    if (!organization) continue;
    organizations.set(organization.id, toOrganization(organization));
    memberships.push({
      organizationId: organization.id,
      role: row.role,
      legalName: organization.legal_name,
    });
  }

  const profile = await supabase
    .from("profiles")
    .select("active_organization_id")
    .eq("id", userId)
    .maybeSingle();

  if (profile.error) return { status: "unavailable" };

  let activeId = profile.data?.active_organization_id ?? null;
  if (activeId && !organizations.has(activeId)) activeId = null;
  if (!activeId && memberships.length === 1) {
    activeId = memberships[0].organizationId;
    await supabase.from("profiles").update({ active_organization_id: activeId }).eq("id", userId);
  }

  const organization = activeId ? organizations.get(activeId) ?? null : null;
  const role = memberships.find((item) => item.organizationId === organization?.id)?.role ?? null;

  return {
    status: "ready",
    supabase,
    userId,
    organization,
    role,
    permissions: role ? permissionsFor(role) : null,
    memberships,
  };
}

export function databaseMessage(error: { code?: string; message?: string }) {
  const message = error.message ?? "";
  if (message.includes("employment status change is restricted")) {
    return "O analista não altera a situação do vínculo.";
  }
  if (message.includes("overlapping shift")) {
    return "Esta pessoa já está escalada em um turno que se sobrepõe a este horário.";
  }
  if (message.includes("published schedule version is immutable")) {
    return "A versão publicada não pode ser alterada.";
  }
  if (message.includes("schedule publish is restricted")) {
    return "Somente administrador e gestor de RH publicam a escala.";
  }
  if (message.includes("schedule draft is restricted")) return "Você não tem permissão para editar a escala.";
  if (message.includes("schedule draft already exists")) return "Já existe um rascunho desta escala.";
  if (message.includes("schedule revision requires the published version")) {
    return "A revisão sai da versão publicada mais recente.";
  }
  if (message.includes("schedule period is invalid")) return "O período da escala precisa ter entre 1 e 366 dias.";
  if (message.includes("schedule rest parameter is invalid")) {
    return "O descanso mínimo adotado precisa ficar entre 1 e 48 horas.";
  }
  if (message.includes("member invite is restricted")) return "Você não tem permissão para convidar.";
  if (message.includes("member role is invalid")) return "Escolha um papel da empresa.";
  if (message.includes("member email is invalid")) return "Informe um e-mail válido.";
  if (message.includes("member list is restricted")) return "Você não tem permissão para ver os usuários.";
  if (message.includes("last company admin is protected")) {
    return "A empresa precisa manter ao menos um administrador ativo.";
  }
  if (message.includes("invite change is restricted")) return "Este convite não pode ser alterado.";
  if (message.includes("rule adoption is restricted")) return "Você não tem permissão para adotar regras.";
  if (message.includes("compliance run is restricted")) return "Você não tem permissão para analisar a escala.";
  if (message.includes("compliance status is invalid")) return "A análise não passou na validação.";
  if (message.includes("compliance analysis is immutable")) return "A análise gravada não pode ser alterada.";
  if (message.includes("schedule shift is invalid")) return "O turno ou o intervalo não passou na validação.";
  if (message.includes("simulation save is restricted")) return "Você não tem permissão para simular.";
  if (message.includes("simulation name is invalid")) return "Informe o nome do cenário.";
  if (message.includes("simulation result is invalid")) return "A simulação não passou na validação.";
  if (message.includes("simulation scenario is immutable")) return "O cenário gravado não pode ser alterado.";
  if (message.includes("absence save is restricted")) return "Você não tem permissão para gravar férias ou indisponibilidade.";
  if (message.includes("absence period overlaps")) return "Este período se sobrepõe a outro. Nada foi gravado.";
  if (message.includes("absence period is invalid")) return "Informe um período válido de até 366 dias.";
  if (message.includes("employee link is restricted")) return "Você não tem permissão para vincular a conta.";
  if (message.includes("employee link email is invalid")) return "Informe o e-mail da conta.";
  if (message.includes("employee account was not found")) return "Não há conta com esse e-mail.";
  if (message.includes("location acknowledgement is missing")) return "Registre o aviso de localização antes de marcar o ponto.";
  if (message.includes("location acknowledgement is restricted") || message.includes("attendance punch is restricted")) {
    return "Sua conta não está vinculada a um funcionário.";
  }
  if (message.includes("attendance location is invalid")) return "A localização não foi capturada.";
  if (message.includes("attendance mark is invalid")) return "Escolha o tipo da marcação.";
  if (message.includes("attendance approval is restricted")) return "Você não tem permissão para aprovar a marcação.";
  if (message.includes("attendance approval is invalid") || message.includes("attendance record is immutable")) {
    return "Esta marcação não pode ser alterada.";
  }
  if (message.includes("geofence save is restricted")) return "Você não tem permissão para gravar o raio.";
  if (message.includes("late tolerance save is restricted")) return "Você não tem permissão para gravar a tolerância.";
  if (message.includes("late tolerance is invalid")) return "A tolerância fica entre 0 e 180 minutos.";
  if (message.includes("afd import is restricted")) return "Você não tem permissão para importar o AFD.";
  if (message.includes("afd cpf was not found")) return "Há CPF no arquivo que não está na empresa. Nenhuma marcação foi gravada.";
  if (message.includes("afd nsr is duplicated")) return "O arquivo repete um NSR. Nenhuma marcação foi gravada.";
  if (message.includes("afd file is invalid")) return "O arquivo AFD não passou na validação. Nenhuma marcação foi gravada.";
  if (message.includes("employee is outside the establishment")) {
    return "O funcionário pertence a outro estabelecimento.";
  }
  if (message.includes("employee cannot be scheduled")) return "Somente funcionário ativo entra na escala.";
  if (message.includes("overlapping contract")) return "O contrato se sobrepõe a outro período.";
  if (message.includes("outside the organization")) {
    return "O vínculo informado não pertence a esta empresa.";
  }
  if (message.includes("import is restricted")) return "Você não tem permissão para importar.";
  if (message.includes("duplicate value at line")) {
    const line = message.match(/line (\d+)/)?.[1];
    return line
      ? `A linha ${line} repete matrícula ou CPF. Nenhum funcionário foi gravado.`
      : "Há matrícula ou CPF repetido. Nenhum funcionário foi gravado.";
  }
  if (message.includes("import failed at line")) {
    return "A importação foi interrompida. Nenhum funcionário foi gravado.";
  }
  if (error.code === "42501") return "Você não tem permissão para esta alteração.";
  if (error.code === "23505") return "Já existe um registro com este identificador.";
  if (error.code === "PGRST202" || error.code === "42883") {
    if (message.includes("import_employee_batch")) {
      return "Aplique a migration de importação no Supabase antes de enviar o arquivo.";
    }
    if (
      message.includes("invite_organization_member") ||
      message.includes("list_organization_members") ||
      message.includes("accept_pending_invites")
    ) {
      return "Aplique a migration de usuários no Supabase antes de continuar.";
    }
    if (message.includes("adopt_standard_bundle") || message.includes("save_compliance_analysis")) {
      return "Aplique a migration de conformidade no Supabase antes de continuar.";
    }
    if (message.includes("save_simulation")) {
      return "Aplique a migration do simulador no Supabase antes de continuar.";
    }
    if (message.includes("adopt_jornada_5x2") || message.includes("create_proposed_schedule")) {
      return "Aplique a migration da jornada 5x2 no Supabase antes de continuar.";
    }
    if (message.includes("delete_schedule_draft")) {
      return "Aplique a migration das regras em vigor no Supabase antes de excluir o rascunho.";
    }
    if (
      message.includes("record_attendance_punch") ||
      message.includes("import_afd_batch") ||
      message.includes("save_employee_absence") ||
      message.includes("link_employee_account") ||
      message.includes("acknowledge_location_notice")
    ) {
      return "Aplique a migration de ponto no Supabase antes de continuar.";
    }
    return "Aplique a migration de escalas no Supabase antes de continuar.";
  }
  return "Não foi possível concluir a operação.";
}
