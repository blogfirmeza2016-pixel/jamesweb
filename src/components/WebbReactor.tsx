import React from 'react';

interface WebbReactorProps {
  size?: number;
  active?: boolean;
  className?: string;
}

// 18 hexagonal mirror segment centers (flat-top axial layout, radius 8)
const HEX_CENTERS: Array<[number, number]> = [
  // Inner ring (6)
  [0, -14.2],
  [12.3, -7.1],
  [12.3, 7.1],
  [0, 14.2],
  [-12.3, 7.1],
  [-12.3, -7.1],
  // Outer ring (12)
  [0, -28.4],
  [12.3, -21.3],
  [24.6, -14.2],
  [24.6, 0],
  [24.6, 14.2],
  [12.3, 21.3],
  [0, 28.4],
  [-12.3, 21.3],
  [-24.6, 14.2],
  [-24.6, 0],
  [-24.6, -14.2],
  [-12.3, -21.3],
];

function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

export const WebbReactor: React.FC<WebbReactorProps> = ({ size = 40, active = false, className = '' }) => {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="-50 -50 100 100" className="h-full w-full overflow-visible">
        {/* Outer cryogenic calibration ring */}
        <circle
          cx="0"
          cy="0"
          r="46"
          fill="none"
          stroke="var(--jw-cyan)"
          strokeWidth="1.2"
          strokeOpacity={active ? 0.8 : 0.32}
          strokeDasharray="10 8"
          className={active ? 'jw-ring-spin' : ''}
        />
        <circle cx="0" cy="0" r="41" fill="none" stroke="var(--jw-border)" strokeWidth="0.9" />

        {/* 18-segment hexagonal gold mirror array inspired by JWST */}
        {HEX_CENTERS.map(([x, y], idx) => (
          <polygon
            key={idx}
            points={hexPoints(x, y, 7.1)}
            fill="var(--jw-gold)"
            fillOpacity={active ? 0.92 : 0.78}
            stroke="var(--jw-bg)"
            strokeWidth="1.3"
          />
        ))}

        {/* Secondary mirror support / central optical core */}
        <polygon points={hexPoints(0, 0, 7.2)} fill="var(--jw-bg)" stroke="var(--jw-gold)" strokeWidth="1.1" />
        <circle
          cx="0"
          cy="0"
          r="3.2"
          fill="var(--jw-cyan)"
          className={active ? 'jw-core-pulse' : ''}
          opacity={active ? 1 : 0.85}
        />
      </svg>
    </span>
  );
};
