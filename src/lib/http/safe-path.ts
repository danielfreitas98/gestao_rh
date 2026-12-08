/** Aceita só caminho interno. Impede redirecionamento aberto após o login. */
export function safeNextPath(value: string | null | undefined) {
  if (!value) return "/dashboard";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/dashboard";
  }
  if (value.includes("://")) return "/dashboard";
  return value;
}
