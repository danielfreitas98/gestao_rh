"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { formatIsoDate } from "@/lib/forms/state";
import { employeeStatusLabels, type EmployeeListItem } from "@/modules/employees/domain/schemas";

const columns: ColumnDef<EmployeeListItem, unknown>[] = [
  { accessorKey: "registration", header: "Matrícula" },
  {
    accessorKey: "name",
    header: "Nome",
    cell: ({ row }) => (
      <Link className="font-medium underline-offset-4 hover:underline" href={`/funcionarios/${row.original.id}`}>
        {row.original.name}
      </Link>
    ),
  },
  {
    accessorKey: "hireDate",
    header: "Admissão",
    cell: ({ row }) => formatIsoDate(row.original.hireDate),
  },
  {
    accessorKey: "jobTitle",
    header: "Cargo",
    cell: ({ row }) => row.original.jobTitle || "—",
  },
  {
    accessorKey: "departmentName",
    header: "Departamento",
    cell: ({ row }) => row.original.departmentName || "—",
  },
  {
    accessorKey: "status",
    header: "Situação",
    cell: ({ row }) => employeeStatusLabels[row.original.status],
  },
];

export function EmployeeTable({
  rows,
  page,
  pageCount,
  query,
}: {
  rows: EmployeeListItem[];
  page: number;
  pageCount: number;
  query: { q: string; status: string; departmentId: string };
}) {
  function href(nextPage: number) {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.status) params.set("status", query.status);
    if (query.departmentId) params.set("departmentId", query.departmentId);
    params.set("page", String(nextPage));
    return `/funcionarios?${params.toString()}`;
  }

  return (
    <div className="space-y-3">
      <DataTable columns={columns} data={rows} caption="Funcionários da empresa" empty="Nenhum funcionário encontrado." />
      <div className="flex items-center justify-between text-sm">
        <p className="text-muted-foreground">
          Página {page} de {pageCount}
        </p>
        <div className="flex gap-2">
          {page > 1 ? (
            <Button asChild variant="outline">
              <Link href={href(page - 1)}>Anterior</Link>
            </Button>
          ) : null}
          {page < pageCount ? (
            <Button asChild variant="outline">
              <Link href={href(page + 1)}>Próxima</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
