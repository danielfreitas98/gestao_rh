import { setActiveOrganizationAction } from "@/modules/companies/application/actions";
import type { MembershipOption } from "@/modules/companies/data/workspace";
import { roleLabels } from "@/modules/companies/domain/access";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

export function OrganizationPicker({ memberships }: { memberships: MembershipOption[] }) {
  return (
    <form action={setActiveOrganizationAction} className="flex max-w-xl flex-col gap-3">
      <label className="text-sm font-medium" htmlFor="organizationId">
        Empresa ativa
      </label>
      <Select id="organizationId" name="organizationId" defaultValue={memberships[0]?.organizationId}>
        {memberships.map((item) => (
          <option key={item.organizationId} value={item.organizationId}>
            {item.legalName} · {roleLabels[item.role]}
          </option>
        ))}
      </Select>
      <Button type="submit">Usar esta empresa</Button>
    </form>
  );
}
