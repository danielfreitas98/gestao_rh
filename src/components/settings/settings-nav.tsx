import Link from "next/link";

export function SettingsNav({ current, canManage }: { current: "conta" | "usuarios"; canManage: boolean }) {
  const item = "text-sm text-muted-foreground";
  const active = "text-sm font-medium text-foreground";
  return (
    <nav className="flex gap-4" aria-label="Configurações">
      <Link href="/configuracoes" className={current === "conta" ? active : item} aria-current={current === "conta" ? "page" : undefined}>
        Conta
      </Link>
      {canManage ? (
        <Link
          href="/configuracoes/usuarios"
          className={current === "usuarios" ? active : item}
          aria-current={current === "usuarios" ? "page" : undefined}
        >
          Usuários
        </Link>
      ) : null}
    </nav>
  );
}
