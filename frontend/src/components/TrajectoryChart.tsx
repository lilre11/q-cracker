"use client";

import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CrackFrame } from "@/types/quantum";
import { idealAngle } from "@/lib/grover";

interface TrajectoryChartProps {
  frames: CrackFrame[];
  numQubits: number;
  optimalIteration: number;
  /** The optimum only holds without noise, so noisy charts say so. */
  ideal: boolean;
  /** Last iteration on the x axis. */
  horizon: number;
  /** Draw the theory line only as far as the run has gone. */
  hideFuture?: boolean;
}

export function TrajectoryChart({
  frames,
  numQubits,
  optimalIteration,
  ideal,
  horizon,
  hideFuture = false,
}: TrajectoryChartProps) {
  const data = useMemo(() => {
    const simulated = new Map(frames.map((f) => [f.iteration, f.target_probability * 100]));
    const reached = frames.length > 0 ? frames[frames.length - 1].iteration : -1;
    return Array.from({ length: horizon + 1 }, (_, k) => ({
      iteration: k,
      simulated: simulated.get(k),
      theory:
        numQubits > 0 && (!hideFuture || k <= reached)
          ? Math.sin(idealAngle(k, numQubits)) ** 2 * 100
          : undefined,
    }));
  }, [frames, numQubits, horizon, hideFuture]);

  return (
    <figure>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold">Chance of measuring the secret</h3>
        <div className="flex gap-4 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <svg width="18" height="4" aria-hidden="true">
              <line x1="0" y1="2" x2="18" y2="2" stroke="var(--color-quantum)" strokeWidth="3" />
            </svg>
            Simulated
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="18" height="4" aria-hidden="true">
              <line
                x1="0"
                y1="2"
                x2="18"
                y2="2"
                stroke="var(--color-control)"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
            </svg>
            Perfect-register theory
          </span>
        </div>
      </div>

      <div className="mt-2 h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 20, right: 12, left: -8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis
              dataKey="iteration"
              type="number"
              domain={[0, horizon]}
              allowDecimals={false}
              tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              axisLine={{ stroke: "var(--color-control)" }}
              tickLine={false}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              unit="%"
              tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                border: "1px solid var(--color-control)",
                borderRadius: 6,
                fontSize: 13,
              }}
              formatter={(value: number, name: string) => [
                `${value.toFixed(2)}%`,
                name === "theory" ? "Theory" : "Simulated",
              ]}
              labelFormatter={(k) => `Iteration ${k}`}
            />
            {optimalIteration <= horizon && (
              <ReferenceLine
                x={optimalIteration}
                stroke="var(--color-control)"
                label={({ viewBox }: { viewBox: { x: number; y: number } }) => (
                  <text
                    x={viewBox.x}
                    y={viewBox.y - 7}
                    // Keep the label inside the chart when the line sits at its right edge.
                    textAnchor={optimalIteration > horizon * 0.7 ? "end" : "middle"}
                    fontSize={12}
                    fill="var(--color-ink)"
                  >
                    {ideal ? "best" : "best without noise"}: {optimalIteration}
                  </text>
                )}
              />
            )}
            <Line
              type="monotone"
              dataKey="theory"
              stroke="var(--color-control)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="simulated"
              stroke="var(--color-quantum)"
              strokeWidth={3}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-1 max-w-[70ch] text-xs text-muted">
        By Grover iteration, scored by the referee. With no noise the two lines coincide. Under
        noise, the gap between them is the decoherence.
      </figcaption>
    </figure>
  );
}
