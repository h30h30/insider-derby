import React from "react";

interface Props {
  color: string;
  secondary?: string;
  running?: boolean;
  size?: number;
}

export const JockeySprite: React.FC<Props> = ({
  color,
  secondary = "#e2e8f0",
  running = false,
  size = 54,
}) => {
  return (
    <svg
      width={size}
      height={Math.round(size * 0.78)}
      viewBox="0 0 84 64"
      fill="none"
      className={running ? "jockey-svg running" : "jockey-svg"}
      style={{ filter: `drop-shadow(0 0 8px ${color}88)` }}
    >
      {/* Speed trails when running */}
      {running && (
        <g className="speed-lines" opacity="0.8">
          <line x1="2" y1="24" x2="16" y2="24" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="0" y1="34" x2="12" y2="34" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          <line x1="4" y1="44" x2="18" y2="44" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {/* Flowing tail */}
      <path
        d="M19 33 C11 31, 8 38, 12 43 C15 39, 18 39, 22 38 Z"
        fill={color}
      />

      {/* Back legs */}
      <path
        className="leg-back"
        d="M24 41 L16 56 L21 57 L28 45"
        stroke="#cbd5e1"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M31 42 L28 57"
        stroke="#94a3b8"
        strokeWidth="3.8"
        strokeLinecap="round"
      />

      {/* Horse body */}
      <path
        d="M21 33 C25 27, 45 26, 56 29 C61 30, 64 35, 60 40 C55 44, 34 45, 24 42 C20 40, 19 36, 21 33 Z"
        fill="#1e293b"
        stroke={color}
        strokeWidth="2.2"
      />

      {/* Saddle & number cloth */}
      <path
        d="M34 27 L49 27 L47 38 L33 38 Z"
        fill={color}
        opacity="0.95"
      />

      {/* Horse neck & head */}
      <path
        d="M53 31 L63 17 L75 21 L73 27 L64 26 L59 38 Z"
        fill="#1e293b"
        stroke={color}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Glowing eye visor */}
      <line x1="66" y1="21" x2="72" y2="22.5" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      {/* Mane glow */}
      <path d="M53 28 L61 16" stroke={color} strokeWidth="3" strokeLinecap="round" />

      {/* Front legs */}
      <path
        className="leg-front"
        d="M54 39 L66 49 L73 45"
        stroke="#e2e8f0"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M50 41 L57 57"
        stroke="#94a3b8"
        strokeWidth="3.8"
        strokeLinecap="round"
      />

      {/* Jockey Torso (Racing Silks) */}
      <path
        d="M35 28 L42 15 L53 18 L48 28 Z"
        fill={color}
        stroke="#ffffff"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Jockey Arm holding reins */}
      <path
        d="M49 20 L61 23"
        stroke={secondary}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* Jockey Leg */}
      <path
        d="M39 27 L44 35 L39 39"
        stroke="#f8fafc"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Jockey Helmet + Visor */}
      <circle cx="49" cy="11.5" r="5.5" fill={color} stroke="#ffffff" strokeWidth="1.5" />
      <path d="M50 10 L55.5 11.5 L50 13 Z" fill="#0f172a" />
      <line x1="51" y1="11.5" x2="54.5" y2="11.5" stroke="#38bdf8" strokeWidth="1.5" />
    </svg>
  );
};