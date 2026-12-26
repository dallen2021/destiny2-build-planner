import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/session/cookies";
import { unsealSession } from "@/lib/session/session";
import { Planner } from "@/components/planner/planner";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ auth?: string; view?: string; theme?: string }>;
}) {
  const { auth, view, theme } = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await unsealSession(token) : null;
  return (
    <Planner
      signedIn={!!session}
      auth={auth}
      view={view}
      theme={theme}
      membership={session?.destinyMembership?.membershipId}
      accounts={session?.memberships ?? []}
    />
  );
}
