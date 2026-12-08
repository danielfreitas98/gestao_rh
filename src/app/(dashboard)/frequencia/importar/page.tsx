import Link from "next/link";
import { redirect } from "next/navigation";
import { AfdImportForm } from "@/components/attendance/attendance-forms";
import { loadWorkspace } from "@/modules/companies/data/workspace";

export const dynamic = "force-dynamic";

export default async function ImportAfdPage() {
  const workspace = await loadWorkspace();
  if (workspace.status === "unauthenticated") redirect("/login");
  if (workspace.status !== "ready" || !workspace.organization || !workspace.permissions?.editEmployees) {
    return <p className="text-sm">Somente o RH importa o AFD.</p>;
  }
  return (
    <div className="max-w-xl space-y-6">
      <div>
        <p className="text-sm"><Link href="/frequencia">Frequência</Link></p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Importar AFD</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          O arquivo segue a Portaria MTP 671/2021. O CRC-16 e o hash SHA-256 do registro tipo 7 são conferidos. Se um CPF não estiver na empresa, nenhuma marcação entra.
        </p>
      </div>
      <AfdImportForm />
    </div>
  );
}
