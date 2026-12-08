import { Temporal } from "temporal-polyfill";
import { loadWorkspace } from "@/modules/companies/data/workspace";
import { complianceExport, frequencyExport, pdf, workbook } from "@/modules/reports/data/reports";

export const dynamic = "force-dynamic";

function dateOr(value: string | null, fallback: string) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
}

export async function GET(request: Request) {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") return Response.redirect(new URL("/login", request.url));
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions?.editEmployees) {
    return new Response("Sem permissão para exportar.", { status: 403 });
  }
  const url = new URL(request.url);
  const kind = url.searchParams.get("tipo") === "frequencia" ? "frequencia" : "conformidade";
  const format = url.searchParams.get("formato") === "pdf" ? "pdf" : "xlsx";
  const today = Temporal.Now.plainDateISO("America/Sao_Paulo");
  const from = dateOr(url.searchParams.get("de"), today.subtract({ days: 30 }).toString());
  const to = dateOr(url.searchParams.get("ate"), today.toString());
  const loaded = kind === "frequencia"
    ? await frequencyExport(workspace.supabase, workspace.organization.id, from, to)
    : await complianceExport(workspace.supabase, workspace.organization.id);
  if (loaded.missing) return new Response("Aplique a migration de ponto no Supabase antes de exportar.", { status: 409 });
  const filename = kind === "frequencia" ? "frequencia" : "conformidade";
  if (format === "pdf") {
    return new Response(new Uint8Array(pdf(loaded.rows)), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}.pdf"`,
      },
    });
  }
  const file = await workbook(loaded.rows, kind === "frequencia" ? "Frequência" : "Conformidade");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
    },
  });
}
