"use client";

import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import type { CircuitMetrics } from "@/types/quantum";
import { formatCount } from "@/lib/grover";

function totalGates(counts: Record<string, number> | undefined): number {
  return Object.values(counts ?? {}).reduce((a, b) => a + b, 0);
}

function GateTable({
  title,
  counts,
  depth,
}: {
  title: string;
  counts: Record<string, number>;
  depth: number;
}) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-0.5 text-sm text-muted">
        {formatCount(totalGates(counts))} gates, depth {formatCount(depth)}
      </p>
      <table className="mt-2 w-full border-collapse text-sm">
        <caption className="sr-only">{title}: gate counts</caption>
        <thead>
          <tr className="border-b border-control text-left text-muted">
            <th scope="col" className="py-1.5 pr-3 font-semibold">
              Gate
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Count
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([gate, n]) => (
            <tr key={gate} className="border-b border-line">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                {gate}
              </th>
              <td className="py-1.5 text-right">{formatCount(n)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CircuitPanel({ metrics }: { metrics: CircuitMetrics | null }) {
  const [copied, setCopied] = useState(false);

  if (!metrics) {
    return <p className="text-sm text-muted">The circuit arrives with the last iteration of a run.</p>;
  }

  const qasm = metrics.circuit_qasm ?? "";
  const lineCount = qasm ? qasm.split("\n").length : 0;
  const rawTotal = totalGates(metrics.raw_gate_counts);
  const compiledTotal = totalGates(metrics.transpiled_gate_counts);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(qasm);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be unavailable (insecure context); the text stays selectable.
    }
  };

  const handleDownload = () => {
    const url = URL.createObjectURL(new Blob([qasm], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `grover-step-${metrics.num_qubits}q.qasm`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <p className="max-w-[70ch] text-sm text-muted">
        One Grover iteration, oracle and diffusion together. Ideal runs simulate this circuit; noisy
        runs simulate it translated to rz, sx, x and cx. The multi-controlled gate appears in the
        QASM as its full decomposition.
      </p>

      <div className="mt-5 grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2">
        <GateTable title="As designed" counts={metrics.raw_gate_counts} depth={metrics.raw_depth} />
        <GateTable
          title="Compiled for heavy-hex hardware (rz, sx, x, cx)"
          counts={metrics.transpiled_gate_counts}
          depth={metrics.transpiled_depth}
        />
      </div>

      {rawTotal > 0 && compiledTotal > 0 && (
        <p className="mt-5 max-w-[70ch] text-sm">
          {formatCount(rawTotal)} raw gates become {formatCount(compiledTotal)} compiled gates (
          {(compiledTotal / rawTotal).toFixed(1)}×), and each extra gate is a chance to decohere,
          which is why noise destroys the result.
        </p>
      )}

      {qasm && (
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">OpenQASM 3 source</h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleCopy} className="btn">
                {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                {copied ? "Copied" : "Copy"}
              </button>
              <button type="button" onClick={handleDownload} className="btn">
                <Download className="h-4 w-4" aria-hidden />
                Download .qasm
              </button>
            </div>
          </div>
          <details className="mt-2">
            <summary className="min-h-10 py-2 text-sm font-semibold text-quantum-deep">
              Show the source, {formatCount(lineCount)} lines
            </summary>
            <pre
              tabIndex={0}
              aria-label="OpenQASM 3 source"
              className="max-h-80 overflow-auto rounded-[6px] bg-rail p-3 font-mono text-xs leading-relaxed"
            >
              {qasm}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}
