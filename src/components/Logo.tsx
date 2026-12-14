import { useId } from "react";

/**
 * SPEEDRACER motorsport emblem & kinetic wordmark.
 * Custom faceted racing crest with twin aerodynamic speed blades and metallic
 * beveled edge, paired with a sharp italic two-tone display wordmark.
 */
export default function Logo({
  size = "md",
  className = "",
}: {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const dims = {
    sm: { mark: 28, text: "text-[1.15rem]", gap: "gap-2", barH: "h-[2px]" },
    md: { mark: 36, text: "text-[1.55rem]", gap: "gap-2.5", barH: "h-[2.5px]" },
    lg: { mark: 46, text: "text-[2.15rem]", gap: "gap-3", barH: "h-[3px]" },
    xl: { mark: 60, text: "text-[2.9rem]", gap: "gap-4", barH: "h-[3.5px]" },
  }[size];

  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap select-none ${dims.gap} ${className}`}>
      <svg
        width={dims.mark}
        height={dims.mark}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_0_18px_rgba(255,45,122,0.55)]"
      >
        <defs>
          <linearGradient id={`${uid}-frame`} x1="4" y1="6" x2="44" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ff2d7a" />
            <stop offset="0.52" stopColor="#ff7a18" />
            <stop offset="1" stopColor="#22e5ff" />
          </linearGradient>
          <linearGradient id={`${uid}-blade`} x1="10" y1="38" x2="40" y2="10" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ff2d7a" />
            <stop offset="0.55" stopColor="#ff7a18" />
            <stop offset="1" stopColor="#ffe14d" />
          </linearGradient>
          <linearGradient id={`${uid}-ice`} x1="14" y1="36" x2="42" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#22e5ff" />
            <stop offset="1" stopColor="#a8f5ff" />
          </linearGradient>
          <linearGradient id={`${uid}-bg`} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#171b2e" />
            <stop offset="1" stopColor="#070912" />
          </linearGradient>
        </defs>

        {/* Chamfered motorsport crest housing */}
        <path
          d="M11 6 H42 L45 12 L37 42 H6 L3 36 Z"
          fill={`url(#${uid}-bg)`}
          stroke={`url(#${uid}-frame)`}
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {/* Inner specular bevel */}
        <path
          d="M12.5 9.5 H39.2 L33.2 38.5 H8.8 Z"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1"
          fill="none"
        />

        {/* Primary aerodynamic racing chevron blade */}
        <path
          d="M13 33 L24 13 H33.5 L25.2 24.5 H34.5 L16.8 37.5 L21.4 27.2 H13 Z"
          fill={`url(#${uid}-blade)`}
        />

        {/* Secondary electric ice apex slash */}
        <path
          d="M27.5 34.5 L37.2 19.5 H41.2 L31.6 34.5 Z"
          fill={`url(#${uid}-ice)`}
        />

        {/* Twin high-speed intake notches */}
        <path d="M9.5 19 H17.5" stroke="#22e5ff" strokeWidth="2.2" strokeLinecap="round" opacity="0.9" />
        <path d="M7.5 24.5 H14" stroke="#ff2d7a" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
      </svg>

      <span className="flex flex-col">
        <span
          className={`font-brand font-bold italic uppercase leading-none tracking-[-0.02em] ${dims.text}`}
        >
          <span className="text-white drop-shadow-[0_2px_10px_rgba(255,255,255,0.22)]">SPEED</span>
          <span className="bg-gradient-to-r from-[#ff2d7a] via-[#ff7a18] to-[#ffe14d] bg-clip-text text-transparent drop-shadow-[0_0_20px_rgba(255,45,122,0.45)]">
            RACER
          </span>
        </span>
        <span
          className={`mt-1 block w-full origin-left -skew-x-12 rounded-full bg-gradient-to-r from-[#ff2d7a] via-[#ff7a18] to-[#22e5ff] opacity-85 ${dims.barH}`}
          aria-hidden="true"
        />
      </span>
    </span>
  );
}
