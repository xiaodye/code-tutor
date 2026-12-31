export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--ct-border-strong)] bg-[var(--ct-surface-2)] ${className}`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
        <path
          d="M6.25 4.25L2.75 8l3.5 3.75M9.75 4.25L13.25 8l-3.5 3.75"
          stroke="var(--ct-text)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="8" r="1.25" fill="var(--ct-accent-ink)" />
      </svg>
    </span>
  );
}
