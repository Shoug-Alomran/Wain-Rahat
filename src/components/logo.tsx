import Link from "next/link";

/** Wordmark: a coin with a question mark. */
export function Logo({ name, href = "/" }: { name: string; href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 font-bold text-fg">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="9" fill="var(--primary)" />
        <circle cx="16" cy="16" r="9" fill="none" stroke="var(--primary-fg)" strokeWidth="2.2" />
        <path
          d="M13.2 13.6a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1-1.5 2v.6"
          fill="none"
          stroke="var(--primary-fg)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="16" cy="21.4" r="1.3" fill="var(--primary-fg)" />
      </svg>
      <span className="text-lg">{name}</span>
    </Link>
  );
}
