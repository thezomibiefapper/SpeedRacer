/**
 * SPEEDRACER wordmark. Inline SVG so it stays sharp at any size and costs no
 * extra request: a nitrous bolt cut by two speed lines, then a two tone
 * wordmark set in the display face.
 */
export default function Logo({
  size = "md",
  className = "",
}: {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const dims = {
    sm: { mark: 20, text: "text-[1.05rem]", gap: "gap-2" },
    md: { mark: 28, text: "text-[1.45rem]", gap: "gap-2.5" },
    lg: { mark: 38, text: "text-[2.1rem]", gap: "gap-3" },
    xl: { mark: 54, text: "text-[3rem]", gap: "gap-4" },
  }[size];

  return (
    <span className={`inline-flex items-center ${dims.gap} ${className}`}>
      <svg
        width={dims.mark}
        height={dims.mark}
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_0_16px_rgba(255,45,122,0.6)]"
      >
        <defs>
          <linearGradient id="sr-bolt" x1="10" y1="36" x2="32" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ff2d7a" />
            <stop offset="0.5" stopColor="#ff6a2e" />
            <stop offset="1" stopColor="#ffe14d" />
          </linearGradient>
          <linearGradient id="sr-line" x1="2" y1="26" x2="18" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#22e5ff" stopOpacity="0.15" />
            <stop offset="1" stopColor="#22e5ff" />
          </linearGradient>
        </defs>
        {/* speed lines */}
        <path d="M2 27 L13 27" stroke="url(#sr-line)" strokeWidth="3" strokeLinecap="round" />
        <path d="M5 20 L15 20" stroke="url(#sr-line)" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
        <path d="M2 13 L11 13" stroke="url(#sr-line)" strokeWidth="3" strokeLinecap="round" opacity="0.4" />
        {/* nitrous bolt */}
        <path
          d="M28 2 L12 22.5 L20.5 22.5 L16.5 38 L34 15.5 L25 15.5 Z"
          fill="url(#sr-bolt)"
          stroke="rgba(0,0,0,0.35)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        {/* flag corner */}
        <path d="M31 31 h4 v4 h-4 z M35 35 h4 v4 h-4 z M35 27 h4 v4 h-4 z M31 39 h4 v0 z" fill="#f2f4f8" opacity="0.85" />
      </svg>
      <span
        className={`font-brand font-bold uppercase leading-none ${dims.text}`}
        style={{ letterSpacing: "-0.015em" }}
      >
        <span className="text-white">SPEED</span>
        <span className="bg-gradient-to-r from-heat via-ember to-gold bg-clip-text text-transparent">RACER</span>
      </span>
    </span>
  );
}
