import { LoginForm } from "@/components/auth/login-form";
import { getPublicEnv } from "@/lib/env";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  const params = await searchParams;
  const notice =
    params.erro === "confirmacao"
      ? "Não foi possível confirmar o acesso. Solicite um novo e-mail."
      : undefined;

  return <LoginForm configured={getPublicEnv().ok} notice={notice} />;
}
