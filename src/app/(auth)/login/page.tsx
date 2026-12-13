import { redirect } from "next/navigation";
import { LoginForm } from "../auth-forms";
import { getSessionUser } from "@/lib/auth";
import { getDict } from "@/lib/i18n/server";
import { safeNext } from "@/lib/validation";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.auth.logIn };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  // Already signed in with a valid (verified) session → skip the form.
  const user = await getSessionUser();
  if (user?.emailVerified) redirect(next);
  return <LoginForm next={next} linkError={sp.error === "link"} />;
}
