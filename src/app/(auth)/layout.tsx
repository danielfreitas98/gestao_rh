export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-background">
      <section className="hidden w-[420px] flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div>
          <p className="text-sm text-white/70">Plataforma</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Gestão de jornadas</h1>
          <p className="mt-4 max-w-sm text-sm leading-6 text-white/80">
            Cadastro da operação, escalas e leitura de conformidade para a empresa.
          </p>
        </div>
        <p className="max-w-sm text-xs leading-5 text-white/60">
          A empresa cliente é a controladora dos dados pessoais. Esta plataforma é operadora e
          trata os dados segundo as instruções dela.
        </p>
      </section>
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-lg border border-border bg-card p-8">{children}</div>
      </div>
    </div>
  );
}
