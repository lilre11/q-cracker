"use client";

import { useMemo } from "react";
import type { CharsetMode, CrackFrame } from "@/types/quantum";
import { decodeKey, formatCount, formatPercent } from "@/lib/grover";

const MAX_ROWS = 100;

type Result = "miss" | "match" | "stopped";

interface Row {
  iteration: number;
  query: number;
  key: string;
  keyHex: string;
  digestHex: string;
  result: Result;
  topState: string | null;
  chance: number;
}

function toHex(value: number, numQubits: number): string {
  const width = Math.max(1, Math.ceil(numQubits / 4));
  return `0x${value.toString(16).padStart(width, "0").toUpperCase()}`;
}

export function QueryLog({ frames, charset }: { frames: CrackFrame[]; charset: CharsetMode }) {
  const { rows, total, goal } = useMemo(() => {
    const withQueries = frames.filter((f) => f.quantum_queries > 0);
    let matchShown = false;
    const all: Row[] = withQueries.map((f) => {
      const cp = f.classical_progress;
      let result: Result = "miss";
      if (cp.found_at_query !== null && cp.queries_used === cp.found_at_query) {
        result = matchShown ? "stopped" : "match";
        matchShown = true;
      }
      return {
        iteration: f.iteration,
        query: f.quantum_queries,
        key: decodeKey(cp.current_key, f.num_qubits, charset),
        keyHex: toHex(cp.current_key, f.num_qubits),
        digestHex: toHex(cp.current_digest, f.num_qubits),
        result,
        topState: f.top_states[0]?.decoded ?? null,
        chance: f.target_probability,
      };
    });
    const last = frames[frames.length - 1];
    return {
      rows: all.slice(-MAX_ROWS).reverse(),
      total: all.length,
      goal: last ? toHex(last.digest, last.num_qubits) : null,
    };
  }, [frames, charset]);

  if (rows.length === 0 || goal === null) {
    return <p className="text-sm text-muted">Each query of both attackers is listed here once a run starts.</p>;
  }

  const cell = "whitespace-nowrap border-b border-line px-3 py-1.5";
  const head = "sticky bg-white px-3 text-left font-semibold";

  return (
    <div>
      <p className="max-w-[70ch] text-sm text-muted">
        Goal: a key whose hash is <span className="font-mono">{goal}</span>. Keys are tried in a
        pseudo-random full-cycle order, so the cost does not depend on where the secret sits. The
        chance column is scored by the referee and is not known to the engine.
        {charset === "PIN" && " A ? stands for a 4-bit value that is not a digit."}
        {total > MAX_ROWS && ` Showing the latest ${MAX_ROWS} of ${formatCount(total)} queries.`}
      </p>
      <div
        role="region"
        aria-label="Query log, newest first"
        tabIndex={0}
        className="mt-4 max-h-80 overflow-auto rounded-[6px] border border-line"
      >
        <table className="w-full min-w-[42rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th
                scope="col"
                rowSpan={2}
                className={`${head} top-0 z-10 border-b border-control align-bottom`}
              >
                Query
              </th>
              <th
                scope="colgroup"
                colSpan={3}
                className={`${head} top-0 z-10 h-8 border-b border-line text-classical`}
              >
                Classical
              </th>
              <th
                scope="colgroup"
                colSpan={2}
                className={`${head} top-0 z-10 h-8 border-b border-line border-l text-quantum`}
              >
                Grover
              </th>
            </tr>
            <tr>
              <th scope="col" className={`${head} top-8 z-10 border-b border-control py-1.5`}>
                Key tried
              </th>
              <th scope="col" className={`${head} top-8 z-10 border-b border-control py-1.5`}>
                Its hash
              </th>
              <th scope="col" className={`${head} top-8 z-10 border-b border-control py-1.5`}>
                Result
              </th>
              <th
                scope="col"
                className={`${head} top-8 z-10 border-b border-l border-control py-1.5`}
              >
                Grover&rsquo;s top state
              </th>
              <th scope="col" className={`${head} top-8 z-10 border-b border-control py-1.5 text-right`}>
                Chance of the secret
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.iteration}>
                <th scope="row" className={`${cell} text-left font-normal`}>
                  {formatCount(r.query)}
                </th>
                <td className={cell}>
                  &ldquo;{r.key}&rdquo; <span className="ml-1 font-mono text-muted">{r.keyHex}</span>
                </td>
                <td className={`${cell} font-mono`}>{r.digestHex}</td>
                <td
                  className={`${cell} ${r.result === "match" ? "font-semibold text-classical" : "text-muted"}`}
                >
                  {r.result}
                </td>
                <td className={`${cell} border-l`}>
                  {r.topState === null ? "none" : <>&ldquo;{r.topState}&rdquo;</>}
                </td>
                <td className={`${cell} text-right`}>{formatPercent(r.chance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
