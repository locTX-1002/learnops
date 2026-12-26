import type { Metadata } from "next";
import { SetPassword } from "@/features/auth/set-password";

export const metadata: Metadata = { robots: { index: false } };

export default async function SetPasswordPage({ searchParams }: PageProps<"/signup/set-password">) {
  const { token } = await searchParams;
  return <SetPassword token={typeof token === "string" ? token : ""} />;
}
