import { ForgotPasswordForm } from "../auth-forms";
import { getDict } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.auth.resetTitle };
}

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
