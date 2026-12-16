import type { CrackFrame } from "@/types/quantum";
import { idealAngle } from "@/lib/grover";

interface RotationDialProps {
  frame: CrackFrame | null;
  /** Noiseless runs rotate by an exact angle; noisy ones only have an effective one. */
  ideal: boolean;
  extent?: "half" | "full";
  className?: string;
}

const R = 100;
const CX = 130;

export function RotationDial({ frame, ideal, extent = "half", className }: RotationDialProps) {
  const k = frame?.iteration ?? 0;
  const n = frame?.num_qubits ?? 0;

  let angle: number | null = null;
  if (frame) {
    if (ideal) {
      angle = idealAngle(k, n);
    } else {
      angle = Math.asin(Math.sqrt(Math.min(1, Math.max(0, frame.target_probability))));
    }
  }

  // A long capped run can pass 180 degrees even in the compact dial.
  const full = extent === "full" || (angle !== null && angle > Math.PI);
  const cy = full ? 134 : 130;
  const height = full ? 248 : 152;
  const at = (a: number, r = R) => `${(CX + r * Math.cos(a)).toFixed(2)},${(cy - r * Math.sin(a)).toFixed(2)}`;

  const trail: string[] = [];
  if (angle !== null && ideal) {
    const start = idealAngle(0, n);
    for (let i = 0; i <= 60; i++) trail.push(at(start + ((angle - start) * i) / 60));
  }

  const degrees = angle === null ? null : ((angle * 180) / Math.PI).toFixed(1);
  const label =
    degrees === null
      ? "State rotation dial, waiting for a run."
      : `State vector at ${degrees} degrees. 90 degrees points exactly at the secret.`;

  return (
    <svg viewBox={`0 0 260 ${height}`} className={className} role="img" aria-label={label}>
      <g fill="none" stroke="var(--color-control)" strokeWidth="1.25">
        {full ? (
          <circle cx={CX} cy={cy} r={R} strokeDasharray="2 4" />
        ) : (
          <path d={`M ${at(0)} A ${R} ${R} 0 0 0 ${at(Math.PI)}`} strokeDasharray="2 4" />
        )}
        <line x1={CX} y1={cy} x2={CX + R + 12} y2={cy} />
        <line x1={CX} y1={cy} x2={CX} y2={cy - R - 6} />
      </g>
      <text x={CX} y={cy - R - 12} textAnchor="middle" fontSize="12" fill="var(--color-ink)">
        secret |ω⟩
      </text>
      <text x="258" y={cy + 16} textAnchor="end" fontSize="12" fill="var(--color-muted)">
        everything else |s′⟩
      </text>

      {trail.length > 0 && (
        <polyline
          points={trail.join(" ")}
          fill="none"
          stroke="var(--color-quantum)"
          strokeOpacity="0.3"
          strokeWidth="6"
        />
      )}
      {degrees !== null && (
        <g transform={`rotate(${-Number(degrees)} ${CX} ${cy})`}>
          <line
            x1={CX}
            y1={cy}
            x2={CX + R}
            y2={cy}
            stroke="var(--color-quantum)"
            strokeWidth="3"
          />
          <circle cx={CX + R} cy={cy} r="6" fill="var(--color-quantum)" />
        </g>
      )}
      <circle cx={CX} cy={cy} r="3" fill="var(--color-ink)" />
    </svg>
  );
}
