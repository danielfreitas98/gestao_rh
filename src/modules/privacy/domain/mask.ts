/** Máscara de exibição. Não substitui o controle de acesso. */
export function maskCpf(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11) return "***.***.***-**";
  return `***.***.***-${digits.slice(9)}`;
}
