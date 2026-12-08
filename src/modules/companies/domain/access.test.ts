import { describe, expect, it } from "vitest";
import { permissionsFor } from "@/modules/companies/domain/access";

describe("permissões da empresa", () => {
  it("reserva empresa e departamento ao administrador e ao gestor", () => {
    expect(permissionsFor("company_admin").editStructure).toBe(true);
    expect(permissionsFor("hr_manager").editStructure).toBe(true);
    expect(permissionsFor("hr_analyst").editStructure).toBe(false);
    expect(permissionsFor("viewer").editStructure).toBe(false);
  });

  it("esconde CPF e filiação do visualizador e trava a situação do vínculo do analista", () => {
    expect(permissionsFor("viewer").readSensitive).toBe(false);
    expect(permissionsFor("hr_analyst").readSensitive).toBe(true);
    expect(permissionsFor("hr_analyst").changeStatus).toBe(false);
    expect(permissionsFor("hr_analyst").editEmployees).toBe(true);
    expect(permissionsFor("hr_manager").changeStatus).toBe(true);
  });

  it("deixa o analista redigir a escala e reserva a publicação ao gestor", () => {
    expect(permissionsFor("hr_analyst").editScheduleDraft).toBe(true);
    expect(permissionsFor("hr_analyst").publishSchedule).toBe(false);
    expect(permissionsFor("hr_manager").publishSchedule).toBe(true);
    expect(permissionsFor("company_admin").publishSchedule).toBe(true);
    expect(permissionsFor("viewer").editScheduleDraft).toBe(false);
    expect(permissionsFor("viewer").publishSchedule).toBe(false);
  });

  it("reserva convite e adoção ao administrador e ao gestor, e a análise também ao analista", () => {
    expect(permissionsFor("hr_manager").manageMembers).toBe(true);
    expect(permissionsFor("hr_analyst").manageMembers).toBe(false);
    expect(permissionsFor("hr_analyst").runCompliance).toBe(true);
    expect(permissionsFor("viewer").runCompliance).toBe(false);
    expect(permissionsFor("company_admin").adoptRules).toBe(true);
    expect(permissionsFor("hr_manager").runSimulation).toBe(true);
    expect(permissionsFor("hr_analyst").runSimulation).toBe(false);
    expect(permissionsFor("viewer").runSimulation).toBe(false);
  });
});
