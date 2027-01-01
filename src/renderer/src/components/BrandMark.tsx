interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 32, className = '' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="none"
      aria-label="AdBoard Insights logo"
      className={className}
    >
      <defs>
        <linearGradient
          id="adboard-obsidian-bg"
          x1="128"
          y1="64"
          x2="896"
          y2="960"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#17233B" />
          <stop offset="55%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#090F1D" />
        </linearGradient>
        <linearGradient
          id="adboard-teal-accent"
          x1="420"
          y1="260"
          x2="820"
          y2="760"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2DD4BF" />
          <stop offset="100%" stopColor="#0D9488" />
        </linearGradient>
      </defs>

      <rect
        x="32"
        y="32"
        width="960"
        height="960"
        rx="224"
        fill="url(#adboard-obsidian-bg)"
      />
      <rect
        x="38"
        y="38"
        width="948"
        height="948"
        rx="218"
        stroke="#334155"
        strokeOpacity="0.55"
        strokeWidth="12"
      />

      <circle cx="512" cy="184" r="24" fill="#14B8A6" fillOpacity="0.7" />
      <circle cx="228" cy="348" r="24" fill="#94A3B8" fillOpacity="0.55" />
      <circle cx="228" cy="676" r="24" fill="#94A3B8" fillOpacity="0.55" />
      <circle cx="512" cy="840" r="24" fill="#14B8A6" fillOpacity="0.7" />

      <path
        d="M 672 286 A 276 276 0 1 0 672 738"
        stroke="#F8FAFC"
        strokeWidth="68"
        strokeLinecap="round"
      />

      <path
        d="M 642 382 A 168 168 0 0 1 642 642"
        stroke="#5EEAD4"
        strokeWidth="58"
        strokeLinecap="round"
      />
      <path
        d="M 744 304 A 284 284 0 0 1 744 720"
        stroke="url(#adboard-teal-accent)"
        strokeWidth="58"
        strokeLinecap="round"
      />

      <circle cx="492" cy="512" r="76" fill="url(#adboard-teal-accent)" />
      <circle cx="492" cy="512" r="30" fill="#CCFBF1" />
    </svg>
  );
}
