import { EmailAction } from "../../auth-forms";
import { getDict } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.appName };
}

/**
 * Custom Firebase email action handler: /auth/action?mode=…&oobCode=…
 * Configure it in Firebase Console → Authentication → Templates → "Customize action URL".
 */
export default async function EmailActionPage({ searchParams }: PageProps<"/auth/action">) {
  const sp = await searchParams;
  const mode = typeof sp.mode === "string" ? sp.mode : "";
  const oobCode = typeof sp.oobCode === "string" && sp.oobCode.length <= 512 ? sp.oobCode : "";
  return <EmailAction mode={mode} oobCode={oobCode} />;
}
