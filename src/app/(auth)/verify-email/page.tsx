import { CheckEmail } from "../auth-forms";
import { getDict } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.auth.checkEmailTitle };
}

/**
 * Reached when a session exists but the email isn't verified. (Normally
 * /api/auth/session refuses those, so this is a fallback.)
 */
export default function VerifyEmailPage() {
  return <CheckEmail />;
}
