/**
 * Wordmark glyph: three stacked rules, the smallest one shortened. It reads as a
 * stack/layer mark at 16px and carries no decorative meaning beyond the name.
 */
export function StackMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
    >
      <path d="M3 3.75h10" />
      <path d="M3 8h6.75" />
      <path d="M3 12.25h10" />
    </svg>
  )
}
