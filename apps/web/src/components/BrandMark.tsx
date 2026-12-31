export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-(--ct-border-strong) bg-(--ct-surface-2) ${className}`}
    >
      <svg viewBox="2.6 3.8 14.8 13.8" className="h-3.5 w-auto" fill="none">
        <path
          d="M3.6 4.8C3.6 9.6 6.2 14.6 10 16.6C13.8 14.6 16.4 9.6 16.4 4.8"
          stroke="var(--ct-text)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="10" cy="10.2" r="2" fill="var(--ct-accent-ink)" />
      </svg>
    </span>
  );
}
