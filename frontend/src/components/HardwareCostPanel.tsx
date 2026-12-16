import type { ReactNode } from "react";
import type { CircuitMetrics, ClassicalProgress } from "@/types/quantum";
import { formatCount } from "@/lib/grover";

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const toSuperscript = (n: number) =>
  String(n)
    .split("")
    .map((c) => SUPERSCRIPT[Number(c)])
    .join("");

const UNITS: Array<[number, string]> = [
  [1e-9, "ns"],
  [1e-6, "µs"],
  [1e-3, "ms"],
  [1, "s"],
  [60, "min"],
  [3600, "hours"],
  [86400, "days"],
  [31_557_600, "years"],
];

/** Seconds as a readable duration. Never prints 0.0, and never overflows into noise. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return "over 10³⁰⁰ years";
  if (seconds < 1e-9) return "under 1 ns";

  const years = seconds / 31_557_600;
  if (years >= 1e7) return `over 10${toSuperscript(Math.floor(Math.log10(years)))} years`;

  let i = UNITS.length - 1;
  while (i > 0 && seconds < UNITS[i][0]) i--;
  let value = seconds / UNITS[i][0];
  // 999.97 ms rounds to 1000 ms; show it as the next unit up instead.
  if (i < UNITS.length - 1 && i < 3 && Number(value.toFixed(0)) >= 1000) {
    i++;
    value = seconds / UNITS[i][0];
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toLocaleString("en-US", { maximumFractionDigits: digits })} ${UNITS[i][1]}`;
}

function Pow2({ v }: { v: number }) {
  return (
    <>
      2<sup>{v.toFixed(1)}</sup>
    </>
  );
}

function Pow10({ v }: { v: number }) {
  return (
    <>
      10<sup>{v.toFixed(1)}</sup>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="mt-2 max-w-[44rem] border-t border-line text-sm">{children}</dl>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line py-2">
      <dt className="text-muted">{label}</dt>
      <dd className="shrink-0 text-right font-semibold">{children}</dd>
    </div>
  );
}

export function HardwareCostPanel({
  metrics,
  classical,
}: {
  metrics: CircuitMetrics | null;
  classical: ClassicalProgress | null;
}) {
  if (!metrics) {
    return <p className="text-sm text-muted">Hardware figures arrive with the last iteration of a run.</p>;
  }

  const fullBits = metrics.full_num_qubits || metrics.num_qubits;

  return (
    <div className="space-y-8">
      <Group title="This toy search">
        <Facts>
          <Fact label="Logical qubits">{metrics.num_qubits}</Fact>
          <Fact label="Search space N">{formatCount(2 ** metrics.num_qubits)}</Fact>
          <Fact label="Transpiled depth per Grover step">{formatCount(metrics.transpiled_depth)}</Fact>
          <Fact label="Two-qubit CX gates per step, after heavy-hex routing on a 27-qubit IBM topology">
            {formatCount(metrics.two_qubit_gate_count)}
          </Fact>
          <Fact label="Surface-code physical qubits at d=25, about 1,250 per logical">
            {formatCount(metrics.estimated_physical_qubits_surface_code)}
          </Fact>
          <Fact label="Simulator time">{metrics.simulation_wall_time_ms.toFixed(1)} ms</Fact>
          <Fact label="Method">{metrics.simulation_method}</Fact>
          {classical && (
            <Fact label="Toy permutation speed on this machine">
              {formatCount(classical.keys_per_second)} keys/s
            </Fact>
          )}
        </Facts>
      </Group>

      <Group title="Real SHA-256, quoted from the literature">
        <Facts>
          <Fact label="Logical qubits">
            <Pow2 v={metrics.sha256_logical_qubits_log2} />
          </Fact>
          <Fact label="Cycles deep">
            <Pow2 v={metrics.sha256_attack_depth_log2_cycles} />
          </Fact>
          <Fact label="Oracle queries">
            <Pow2 v={metrics.sha256_queries_log2} />
          </Fact>
        </Facts>
        <p className="mt-3 max-w-[70ch] text-sm text-muted">
          Source: {metrics.sha256_citation}. These figures are quoted, not simulated or measured
          here. This app searches a toy permutation, not SHA-256.
        </p>
      </Group>

      {classical && (
        <Group title="Classical search against real SHA-256, calculated here">
          <Facts>
            <Fact label={`Average time, ${fullBits}-bit secret`}>
              {formatDuration(classical.estimated_sha256_seconds)}
            </Fact>
          </Facts>
          <p className="mt-3 max-w-[70ch] text-sm text-muted">
            Assumes a GPU cluster computing 100 billion hashes per second.
          </p>
        </Group>
      )}

      {metrics.is_extrapolated && (
        <Group title={`Extrapolated to the full ${metrics.full_num_qubits}-bit secret`}>
          <Facts>
            <Fact label="Optimal iterations">
              <Pow10 v={metrics.extrapolated_log10_optimal_iterations} />
            </Fact>
            <Fact label="Circuit depth">
              <Pow10 v={metrics.extrapolated_log10_circuit_depth} />
            </Fact>
            <Fact label="Simulator wall time">
              <Pow10 v={metrics.extrapolated_log10_wall_seconds} /> s
            </Fact>
          </Facts>
          <p className="mt-3 max-w-[70ch] text-sm text-muted">
            Computed in log space, not simulated.
          </p>
        </Group>
      )}
    </div>
  );
}
