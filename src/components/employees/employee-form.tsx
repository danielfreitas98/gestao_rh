"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState } from "react";
import { useForm } from "react-hook-form";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { idleFormState } from "@/lib/forms/state";
import { saveEmployeeAction } from "@/modules/employees/application/actions";
import { employeeFormSchema, employeeStatusLabels } from "@/modules/employees/domain/schemas";
import type { z } from "zod";

type EmployeeFormInput = z.input<typeof employeeFormSchema>;

const statuses = ["active", "leave", "terminated"] as const;

export function EmployeeForm({
  employeeId,
  contractId,
  membershipId,
  values,
  canEdit,
  canChangeStatus,
  canReadSensitive,
  canCreateUnion,
  establishments,
  departments,
  categories,
  unions,
}: {
  employeeId?: string;
  contractId?: string;
  membershipId?: string;
  values: EmployeeFormInput;
  canEdit: boolean;
  canChangeStatus: boolean;
  canReadSensitive: boolean;
  canCreateUnion: boolean;
  establishments: { id: string; name: string }[];
  departments: { id: string; name: string; establishmentId: string | null }[];
  categories: { id: string; name: string }[];
  unions: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(saveEmployeeAction, idleFormState);
  const form = useForm<EmployeeFormInput>({
    resolver: zodResolver(employeeFormSchema),
    defaultValues: values,
  });
  // react-hook-form não entrega watch de um jeito que o compilador do React memoriza.
  // eslint-disable-next-line react-hooks/incompatible-library -- limite conhecido da biblioteca
  const establishmentId = form.watch("establishmentId");
  // eslint-disable-next-line react-hooks/incompatible-library -- limite conhecido da biblioteca
  const departmentId = form.watch("departmentId");
  const visibleDepartments = departments.filter(
    (item) =>
      item.id === departmentId ||
      !establishmentId ||
      item.establishmentId === establishmentId ||
      !item.establishmentId,
  );
  const error = (name: keyof EmployeeFormInput) =>
    form.formState.errors[name]?.message ?? state.fieldErrors?.[name]?.[0];

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={form.handleSubmit((input) => {
        const data = new FormData();
        if (employeeId) data.set("employeeId", employeeId);
        if (contractId) data.set("contractId", contractId);
        if (membershipId) data.set("membershipId", membershipId);
        for (const [key, value] of Object.entries(input)) data.set(key, value ?? "");
        startTransition(() => action(data));
      })}
    >
      <FormMessage message={state.message} />
      {!canReadSensitive ? (
        <p className="text-sm text-muted-foreground">
          O visualizador consulta a ficha e o contrato. CPF e filiação sindical ficam fora desta tela.
        </p>
      ) : null}
      {!canChangeStatus && canEdit ? (
        <p className="text-sm text-muted-foreground">
          A situação do vínculo é alterada pelo administrador ou pelo gestor de RH.
        </p>
      ) : null}
      <Tabs defaultValue="dados">
        <TabsList>
          <TabsTrigger value="dados">Dados</TabsTrigger>
          <TabsTrigger value="contrato">Contrato</TabsTrigger>
          {canReadSensitive ? <TabsTrigger value="cpf">CPF</TabsTrigger> : null}
          {canReadSensitive ? <TabsTrigger value="filiacao">Filiação sindical</TabsTrigger> : null}
        </TabsList>
        <TabsContent value="dados" className="grid gap-4 md:grid-cols-2">
          <Field id="registration" label="Matrícula" error={error("registration")}>
            <Input id="registration" disabled={!canEdit} {...form.register("registration")} />
          </Field>
          <Field id="name" label="Nome" error={error("name")}>
            <Input id="name" disabled={!canEdit} {...form.register("name")} />
          </Field>
          <Field id="hireDate" label="Admissão" error={error("hireDate")}>
            <Input id="hireDate" type="date" disabled={!canEdit} {...form.register("hireDate")} />
          </Field>
          <Field id="status" label="Situação" error={error("status")}>
            {canChangeStatus ? (
              <Select id="status" disabled={!canEdit} {...form.register("status")}>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {employeeStatusLabels[status]}
                  </option>
                ))}
              </Select>
            ) : (
              <>
                <input type="hidden" {...form.register("status")} />
                <Select id="status" value={values.status} disabled>
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {employeeStatusLabels[status]}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </Field>
          <Field id="jobTitle" label="Cargo" error={error("jobTitle")}>
            <Input id="jobTitle" disabled={!canEdit} {...form.register("jobTitle")} />
          </Field>
          <Field id="jobFunction" label="Função" error={error("jobFunction")}>
            <Input id="jobFunction" disabled={!canEdit} {...form.register("jobFunction")} />
          </Field>
          <Field id="establishmentId" label="Estabelecimento" error={error("establishmentId")}>
            <Select id="establishmentId" disabled={!canEdit} {...form.register("establishmentId")}>
              <option value="">Sem estabelecimento</option>
              {establishments.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="departmentId" label="Departamento" error={error("departmentId")}>
            <Select id="departmentId" disabled={!canEdit} {...form.register("departmentId")}>
              <option value="">Sem departamento</option>
              {visibleDepartments.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="categoryId" label="Categoria" error={error("categoryId")}>
            <Select id="categoryId" disabled={!canEdit} {...form.register("categoryId")}>
              <option value="">Sem categoria</option>
              {categories.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
        </TabsContent>
        <TabsContent value="contrato" className="grid gap-4 md:grid-cols-2">
          <Field id="contractType" label="Tipo de contrato" error={error("contractType")}>
            <Input id="contractType" disabled={!canEdit} {...form.register("contractType")} />
          </Field>
          <Field id="regime" label="Regime" error={error("regime")}>
            <Input id="regime" disabled={!canEdit} {...form.register("regime")} />
          </Field>
          <Field id="weeklyHours" label="Carga semanal (horas)" hint="Informe horas. 44 horas viram 2640 minutos." error={error("weeklyHours")}>
            <Input id="weeklyHours" inputMode="decimal" disabled={!canEdit} {...form.register("weeklyHours")} />
          </Field>
          <Field id="dailyHours" label="Jornada diária (horas)" error={error("dailyHours")}>
            <Input id="dailyHours" inputMode="decimal" disabled={!canEdit} {...form.register("dailyHours")} />
          </Field>
        </TabsContent>
        {canReadSensitive ? (
          <TabsContent value="cpf">
            <Field id="cpf" label="CPF" hint="O CPF fica separado da ficha geral." error={error("cpf")}>
              <Input id="cpf" inputMode="numeric" disabled={!canEdit} {...form.register("cpf")} />
            </Field>
          </TabsContent>
        ) : null}
        {canReadSensitive ? (
          <TabsContent value="filiacao" className="grid gap-4 md:grid-cols-2">
            <Field id="unionId" label="Sindicato" error={error("unionId")}>
              <Select id="unionId" disabled={!canEdit} {...form.register("unionId")}>
                <option value="">Sem filiação</option>
                {unions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
            {canCreateUnion ? (
              <Field id="newUnionName" label="Novo sindicato" error={error("newUnionName")}>
                <Input id="newUnionName" disabled={!canEdit} {...form.register("newUnionName")} />
              </Field>
            ) : (
              <p className="text-sm text-muted-foreground md:col-span-2">
                O analista vincula um sindicato já cadastrado pelo administrador ou pelo gestor de RH.
              </p>
            )}
            <Field id="unionValidFrom" label="Início" error={error("unionValidFrom")}>
              <Input id="unionValidFrom" type="date" disabled={!canEdit} {...form.register("unionValidFrom")} />
            </Field>
            <Field id="unionValidTo" label="Fim" error={error("unionValidTo")}>
              <Input id="unionValidTo" type="date" disabled={!canEdit} {...form.register("unionValidTo")} />
            </Field>
          </TabsContent>
        ) : null}
      </Tabs>
      {canEdit ? (
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : "Salvar funcionário"}
        </Button>
      ) : null}
    </form>
  );
}

export const emptyEmployeeForm: EmployeeFormInput = {
  registration: "",
  name: "",
  hireDate: "",
  jobTitle: "",
  jobFunction: "",
  establishmentId: "",
  departmentId: "",
  categoryId: "",
  status: "active",
  contractType: "",
  regime: "",
  weeklyHours: "",
  dailyHours: "",
  cpf: "",
  unionId: "",
  newUnionName: "",
  unionValidFrom: "",
  unionValidTo: "",
};
