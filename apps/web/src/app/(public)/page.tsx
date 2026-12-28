import { cookies } from "next/headers";
import { LandingPage } from "@/features/landing/landing-page";
import { SESSION_COOKIE_NAME } from "@/server/session-cookie";

export default async function HomePage() {
  return <LandingPage signedIn={(await cookies()).has(SESSION_COOKIE_NAME)} />;
}
