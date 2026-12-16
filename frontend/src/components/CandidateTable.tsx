import type { CrackFrame } from "@/types/quantum";
import { formatPercent } from "@/lib/grover";

export function CandidateTable({ frame }: { frame: CrackFrame | null }) {
  if (!frame || frame.top_states.length === 0) {
    return <p className="text-sm text-muted">Start a run to see which keys the register favors.</p>;
  }

  return (
    <div>
      <p className="max-w-[70ch] text-sm text-muted">
        The states the register is most likely to collapse to at iteration {frame.iteration}.
      </p>
      <table className="mt-4 w-full border-collapse text-sm">
        <caption className="sr-only">Most likely measurement outcomes</caption>
        <thead>
          <tr className="border-b border-control text-left text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">
              Value
            </th>
            <th scope="col" className="hidden py-2 pr-3 font-semibold sm:table-cell">
              State
            </th>
            <th scope="col" className="w-full py-2 pr-3 font-semibold">
              Probability
            </th>
            <th scope="col" className="py-2 text-right font-semibold">
              Percent
            </th>
          </tr>
        </thead>
        <tbody>
          {frame.top_states.map((s) => {
            const isSecret = s.bitstring === frame.target_bitstring;
            return (
              <tr key={s.bitstring} className="border-b border-line align-middle">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className={isSecret ? "font-semibold text-quantum-deep" : undefined}>
                    {s.decoded}
                  </span>
                  {isSecret && <span className="ml-2 font-semibold text-quantum-deep">the secret</span>}
                </th>
                <td className="hidden whitespace-nowrap py-2 pr-3 font-mono text-muted sm:table-cell">
                  |{s.bitstring}⟩
                </td>
                <td className="min-w-16 py-2 pr-3">
                  <div className="h-3 overflow-hidden rounded-[3px] bg-track">
                    <div
                      className={`h-full rounded-[3px] ${isSecret ? "bg-quantum" : "bg-control"}`}
                      style={{
                        width: `${Math.min(100, s.probability * 100)}%`,
                        minWidth: s.probability > 0 ? 2 : 0,
                      }}
                    />
                  </div>
                </td>
                <td className="whitespace-nowrap py-2 text-right">{formatPercent(s.probability)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
