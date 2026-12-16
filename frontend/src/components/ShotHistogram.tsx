"use client";

import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CrackFrame, MeasureResponse } from "@/types/quantum";

interface ShotHistogramProps {
  measurement: MeasureResponse | null;
  frame: CrackFrame | null;
}

interface Row {
  label: string;
  bitstring: string;
  decoded: string | null;
  measured: number;
  predicted?: number;
  isTarget: boolean;
}

export function ShotHistogram({ measurement, frame }: ShotHistogramProps) {
  // A single shot is one collapse, not a distribution.
  if (!measurement || measurement.shots <= 1) return null;
  const entries = Object.entries(measurement.counts ?? {});
  if (entries.length === 0) return null;

  // Predicted counts only make sense for the frame the measurement was taken at.
  const predictions = new Map<string, { p: number; decoded: string }>();
  if (frame && frame.iteration === measurement.iteration) {
    for (const st of frame.top_states ?? []) {
      predictions.set(st.bitstring, { p: st.probability, decoded: st.decoded });
    }
  }
  const hasPredictions = predictions.size > 0;

  const rows: Row[] = entries
    .sort((a, b) => b[1] - a[1])
    .map(([bitstring, measured]) => {
      const pred = predictions.get(bitstring);
      return {
        label: pred?.decoded ?? bitstring.slice(-6),
        bitstring,
        decoded: pred?.decoded ?? null,
        measured,
        predicted: pred ? Number((pred.p * measurement.shots).toFixed(1)) : undefined,
        isTarget: bitstring === measurement.target_bitstring,
      };
    });

  const crowded = rows.length > 12;
  const slanted = rows.length > 6;

  return (
    <figure>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold">
          {measurement.shots} shots at iteration {measurement.iteration}
        </h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-[2px] bg-quantum" aria-hidden="true" />
            The secret
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-[2px] bg-control" aria-hidden="true" />
            Other results
          </span>
          {hasPredictions && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-3 rounded-[2px] border-[1.5px] border-ink"
                aria-hidden="true"
              />
              Predicted
            </span>
          )}
        </div>
      </div>

      <div className="mt-2 h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis
              dataKey="label"
              interval={crowded ? "preserveStartEnd" : 0}
              angle={slanted ? -40 : 0}
              textAnchor={slanted ? "end" : "middle"}
              height={slanted ? 52 : 30}
              tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              axisLine={{ stroke: "var(--color-control)" }}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: "var(--color-rail)" }}
              contentStyle={{
                border: "1px solid var(--color-control)",
                borderRadius: 6,
                fontSize: 13,
              }}
              formatter={(value: number, name: string) => [
                `${value} shots`,
                name === "predicted" ? "Predicted" : "Measured",
              ]}
              labelFormatter={(_, payload) => {
                const item = payload?.[0]?.payload as Row | undefined;
                if (!item) return "";
                return `${item.decoded ? `${item.decoded}, ` : ""}|${item.bitstring}⟩${
                  item.isTarget ? ", the secret" : ""
                }`;
              }}
            />
            <Bar maxBarSize={48} dataKey="measured" radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell
                  key={r.bitstring}
                  fill={r.isTarget ? "var(--color-quantum)" : "var(--color-control)"}
                />
              ))}
            </Bar>
            {hasPredictions && (
              <Bar
                maxBarSize={48}
                dataKey="predicted"
                radius={[3, 3, 0, 0]}
                fill="transparent"
                stroke="var(--color-ink)"
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <figcaption className="mt-1 max-w-[70ch] text-xs text-muted">
        Each shot is a real sampled collapse of the simulated register.
        {hasPredictions &&
          ` With ${measurement.shots} shots the bars should sit near the outlined predictions: at the best iteration almost all land on the secret, and past it they scatter. A bar with no outline is outside the most likely states of this iteration.`}
      </figcaption>
    </figure>
  );
}
