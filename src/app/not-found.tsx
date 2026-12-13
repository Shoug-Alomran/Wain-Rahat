import Link from "next/link";
import { getDict } from "@/lib/i18n/server";

export default async function NotFound() {
  const { t } = await getDict();
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <p className="text-6xl font-bold text-primary">404</p>
        <h1 className="mt-2 text-xl font-semibold">{t.errors.notFound}</h1>
        <Link href="/" className="btn-primary mt-6">
          {t.errors.goHome}
        </Link>
      </div>
    </main>
  );
}
