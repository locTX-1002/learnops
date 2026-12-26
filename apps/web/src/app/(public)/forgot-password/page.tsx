import { ForgotPassword } from "@/features/auth/forgot-password";

export default function ForgotPasswordPage() {
  return <ForgotPassword turnstileSiteKey={process.env.TURNSTILE_SITE_KEY ?? ""} />;
}
