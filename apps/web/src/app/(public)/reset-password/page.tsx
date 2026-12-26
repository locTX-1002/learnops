import type { Metadata } from "next";
import { ResetPassword } from "@/features/auth/reset-password";

export const metadata: Metadata = { robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return <ResetPassword token={typeof token === "string" ? token : ""} />;
}
