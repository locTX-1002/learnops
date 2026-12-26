import { SignupFlow } from "@/features/auth/signup-flow";

export default function SignupPage() {
  return <SignupFlow turnstileSiteKey={process.env.TURNSTILE_SITE_KEY ?? ""} />;
}
