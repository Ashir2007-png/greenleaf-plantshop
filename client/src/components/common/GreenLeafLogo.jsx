export default function GreenLeafLogo({
  variant = "light",
  className = "gl-brand-logo",
}) {
  const isDark = variant === "dark";

  return (
    <svg
      viewBox="0 0 240 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="GreenLeaf - Botanical Sanctuary"
    >
      <g transform="translate(2, 2)">
        <path
          d="M 12 22 L 32 22 L 29 38 C 28.5 40 27 41 25 41 L 19 41 C 17 41 15.5 40 15 38 Z"
          fill={isDark ? "#2d6a4f" : "#16533c"}
        />
        <rect
          x="9"
          y="17"
          width="26"
          height="5"
          rx="2.5"
          fill={isDark ? "#8be3ab" : "#1b6348"}
        />
        <path
          d="M 22 5 L 22 18"
          stroke={isDark ? "#8be3ab" : "#16a34a"}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M 22 12 C 14 12 9 9 8 3 C 14 3 20 5.5 22 12 Z"
          fill={isDark ? "#4ade80" : "#22c55e"}
        />
        <path
          d="M 22 12 C 30 12 35 9 36 3 C 30 3 24 5.5 22 12 Z"
          fill={isDark ? "#8be3ab" : "#16a34a"}
        />
        <text
          x="46"
          y="25"
          fontFamily="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
          fontSize="23"
          fontWeight="800"
          letterSpacing="-0.4px"
          fill={isDark ? "#ffffff" : "#16533c"}
        >
          Green<tspan fill={isDark ? "#8be3ab" : "#22c55e"}>Leaf</tspan>
        </text>
        <text
          x="47"
          y="38"
          fontFamily="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
          fontSize="7.5"
          fontWeight="700"
          letterSpacing="2.6px"
          fill={isDark ? "#8be3ab" : "#527965"}
          opacity={isDark ? "0.9" : "1"}
        >
          BOTANICAL SANCTUARY
        </text>
      </g>
    </svg>
  );
}
