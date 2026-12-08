import { RecoveryForm } from "@/components/auth/recovery-form";
import { getPublicEnv } from "@/lib/env";

export default function RecoveryPage() {
  return <RecoveryForm configured={getPublicEnv().ok} />;
}
