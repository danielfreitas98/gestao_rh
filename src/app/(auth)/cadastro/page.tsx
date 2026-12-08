import { SignUpForm } from "@/components/auth/signup-form";
import { getPublicEnv } from "@/lib/env";

export default function SignUpPage() {
  return <SignUpForm configured={getPublicEnv().ok} />;
}
