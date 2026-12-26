import { LoginForm } from "@/features/auth/login-form";
import { safeReturnTo } from "@/features/auth/return-to";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { returnTo } = await searchParams;
  return (
    <LoginForm
      returnTo={safeReturnTo(returnTo)}
      expired={returnTo !== undefined}
      turnstileSiteKey={process.env.TURNSTILE_SITE_KEY ?? ""}
    />
  );
}
