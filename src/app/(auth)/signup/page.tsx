import { SignUpForm } from "../auth-forms";
import { getDict } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.auth.signUp };
}

export default function SignUpPage() {
  return <SignUpForm />;
}
