import { redirect } from "next/navigation";
import { Welcome } from "@/features/shell/welcome";
import { loadCurrentUser } from "@/server/current-user";

export default async function DashboardPage() {
  const user = await loadCurrentUser();
  if (user.status === "signed_out") redirect("/login?returnTo=/dashboard");
  return <Welcome name={user.status === "ok" ? user.displayName : null} />;
}
