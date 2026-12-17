import type { CharsetMode, CrackFrame } from "@/types/quantum";
import { formatCount, formatPercent, secretOf } from "@/lib/grover";

interface RaceStageProps {
  frame: CrackFrame | null;
  charset: CharsetMode;
  isRunning: boolean;
  /** The run ended because of an error rather than the Stop button. */
  interrupted: boolean;
  /** Iterations this run will perform. */
  totalIterations: number;
  /** Cost preview for the current settings, shown before the first frame. */
  expectedClassical: number;
  expectedQuantum: number;
  /** Describes the noise of the run being shown, or null for an ideal run. */
  noiseNote: string | null;
}

const queries = (n: number) => `${formatCount(n)} ${n === 1 ? "query" : "queries"}`;

function headline({
  frame,
  charset,
  isRunning,
  interrupted,
  totalIterations,
  expectedClassical,
  expectedQuantum,
}: RaceStageProps): { title: string; detail: string } {
  if (!frame) {
    return isRunning
      ? {
          title: "Preparing the simulation",
          detail: "Larger registers take longer to produce the first iteration.",
        }
      : {
          title: "Same digest, same price per guess",
          detail:
            expectedClassical < 1
              ? "Both attackers pay one hash query per guess."
              : `Both attackers pay one hash query per guess. Grover should need about ${formatCount(expectedQuantum)}; a classical search needs ${formatCount(expectedClassical)} on average.`,
        };
  }

  const q = frame.quantum_queries;
  const { expected_queries: expected, found, found_at_query: foundAt } = frame.classical_progress;
  const chance = formatPercent(frame.target_probability);

  if (isRunning) {
    return {
      title: `Iteration ${formatCount(frame.iteration)} of ${formatCount(totalIterations)}`,
      detail: `Measuring now would give the secret ${chance} of the time.`,
    };
  }
  if (!frame.is_final) {
    return {
      title: `${interrupted ? "Interrupted" : "Stopped"} at iteration ${formatCount(frame.iteration)} of ${formatCount(totalIterations)}`,
      detail: `The chance of measuring the secret had reached ${chance}.`,
    };
  }
  if (found && foundAt !== null) {
    return {
      title: `The classical search ${foundAt < expected ? "got lucky" : "found it"} at query ${formatCount(foundAt)}`,
      detail: `Its average is ${formatCount(expected)}. Grover used ${formatCount(q)}, with a ${chance} chance of measuring the secret.`,
    };
  }
  if (frame.target_probability < 0.5) {
    return {
      title: `Grover has not found the secret after ${queries(q)}`,
      detail: `Measuring now would give it only ${chance} of the time.`,
    };
  }
  return {
    title: `Grover found ${secretOf(frame, charset)} in ${queries(q)}`,
    detail: `Measuring now gives it ${chance} of the time. A classical search needs ${formatCount(expected)} on average, ${Number((expected / q).toFixed(1))} times more.`,
  };
}

function Lane({
  label,
  status,
  used,
  max,
  tone,
}: {
  label: string;
  status: string;
  used: number;
  max: number;
  tone: "quantum" | "classical";
}) {
  return (
    <div>
      <p className="text-sm">
        <span
          className={`font-semibold ${tone === "quantum" ? "text-quantum" : "text-classical"}`}
        >
          {label}
        </span>{" "}
        <span className="text-muted">{status}</span>
      </p>
      <div className="mt-1.5 h-5 overflow-hidden rounded-[3px] bg-track">
        <div
          className={`h-full rounded-[3px] ${tone === "quantum" ? "bg-quantum" : "bg-classical"}`}
          style={{
            width: `${Math.min(100, (used / max) * 100)}%`,
            minWidth: used > 0 ? 3 : 0,
          }}
        />
      </div>
    </div>
  );
}

export function RaceStage(props: RaceStageProps) {
  const { frame, isRunning, expectedClassical, noiseNote } = props;
  const { title, detail } = headline(props);

  const cp = frame?.classical_progress;
  const quantumUsed = frame?.quantum_queries ?? 0;
  const classicalUsed = cp?.queries_used ?? 0;
  const expected = cp?.expected_queries ?? expectedClassical;
  // One shared axis: a pixel means the same number of queries in both lanes.
  const max = Math.max(expected, quantumUsed, classicalUsed, 1);

  const quantumStatus = !frame
    ? "not started"
    : `${queries(quantumUsed)}${frame.is_final ? ", done" : ""}`;
  const classicalStatus = !cp
    ? "not started"
    : cp.found && cp.found_at_query !== null
      ? `found it at query ${formatCount(cp.found_at_query)}`
      : `${formatCount(classicalUsed)} tried, ${cp.percent_searched.toFixed(2)}% of ${formatCount(cp.total_keys)} keys${isRunning ? "" : ", not found yet"}`;

  return (
    <section aria-labelledby="race-title">
      <h2 id="race-title" className="text-2xl font-semibold leading-tight">
        {title}
      </h2>
      <p className="mt-1 max-w-[70ch] text-[0.9375rem] text-muted">{detail}</p>
      {frame && noiseNote && <p className="mt-1 text-sm text-muted">{noiseNote}</p>}

      <div className="mt-6 space-y-4">
        <Lane label="Grover" status={quantumStatus} used={quantumUsed} max={max} tone="quantum" />
        <Lane
          label="Classical"
          status={classicalStatus}
          used={classicalUsed}
          max={max}
          tone="classical"
        />
        <div className="flex justify-between border-t border-control pt-1.5 text-xs text-muted">
          <span>0</span>
          <span>{formatCount(max / 2)} queries</span>
          <span>
            {formatCount(max)}
            {max === expected && " (classical average)"}
          </span>
        </div>
      </div>

      <p className="mt-3 max-w-[70ch] text-xs text-muted">
        The race counts queries, not seconds. In wall-clock time the classical side wins here,
        because simulating a quantum computer costs far more per query than evaluating the hash.
      </p>
    </section>
  );
}
