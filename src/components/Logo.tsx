/**
 * SPEEDRACER minimalist motorsport monogram & architectural wordmark.
 * Precision dual-apex speed mark in crisp white and signature crimson,
 * paired with balanced Outfit typography.
 */
export default function Logo({
  size = "md",
  className = "",
}: {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const dims = {
    sm: { mark: 26, text: "text-[1.06rem]", gap: "gap-2.5" },
    md: { mark: 32, text: "text-[1.28rem]", gap: "gap-2.5" },
    lg: { mark: 40, text: "text-[1.7rem]", gap: "gap-3" },
    xl: { mark: 52, text: "text-[2.25rem]", gap: "gap-3.5" },
  }[size];

  return (
    <span className={`group inline-flex shrink-0 items-center whitespace-nowrap select-none ${dims.gap} ${className}`}>
      <svg
        width={dims.mark}
        height={dims.mark}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="shrink-0 transition-transform duration-300 ease-out group-hover:scale-[1.04]"
      >
        <rect
          x="1"
          y="1"
          width="34"
          height="34"
          rx="9"
          fill="#0c0f1a"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1.25"
        />
        {/* Primary forward chicane wing in pure crisp white */}
        <path
          d="M9.5 11.5 H24.5 L20.2 17.2 H13.8 L10.8 21.2 H7.2 L12.5 14.2 H8 L9.5 11.5 Z"
          fill="#ffffff"
        />
        {/* Lower racing crimson apex blade */}
        <path
          d="M15.8 18.8 H28.8 L26.5 22 H22.8 L17.6 26.2 H10.5 L15.8 18.8 Z"
          fill="#ff2e5b"
        />
      </svg>

      <span className={`font-display inline-flex items-baseline leading-none tracking-[-0.035em] ${dims.text}`}>
        <span className="font-extrabold text-white">SPEED</span>
        <span className="font-medium text-white/75">RACER</span>
        <span className="ml-0.5 inline-block h-[0.22em] w-[0.22em] rounded-full bg-[#ff2e5b]" aria-hidden="true" />
      </span>
    </span>
  );
}
