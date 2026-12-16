import { Check, X } from "lucide-react";
import type { CrackFrame, MeasureResponse } from "@/types/quantum";
import { RotationDial } from "@/components/RotationDial";
import { ShotHistogram } from "@/components/ShotHistogram";
import { formatCount, formatPercent, idealAngle } from "@/lib/grover";

interface OverRotationStageProps {
  frame: CrackFrame | null;
  ideal: boolean;
  manualIndex: number;
  totalFrames: number;
  isRunning: boolean;
  measurement: MeasureResponse | null;
  isMeasuring: boolean;
  onStep: (delta: number) => void;
  onMeasure: (shots: number) => void;
}

function headline(
  frame: CrackFrame | null,
  isRunning: boolean,
  ideal: boolean,
): { title: string; detail: string } {
  if (!frame) {
    return isRunning
      ? {
          title: "Loading the iterations",
          detail: "The simulator is preparing every step so you can move through them.",
        }
      : {
          title: "Stop at the right moment",
          detail:
            'Each step rotates the state toward the secret, and going past the best iteration rotates it away again. Press "Load iterations" in the settings to begin.',
        };
  }

  const k = frame.iteration;
  const best = frame.optimal_iteration;
  const title = `Iteration ${formatCount(k)}: ${formatPercent(frame.target_probability)} chance of the secret`;

  if (!ideal) {
    return {
      title,
      detail: `Without noise, iteration ${formatCount(best)} would be best. Noise moves the peak earlier and lowers it.`,
    };
  }
  if (k < best) return { title, detail: "Step forward, or measure now." };
  if (k === best) return { title, detail: "This is the best iteration. Measure now." };

  const passed = `You passed the best iteration (${formatCount(best)}).`;
  const angle = idealAngle(k, frame.num_qubits);
  // Between a quarter and a half turn the chance falls with every step; later it comes back.
  return Math.PI / 2 < angle && angle < Math.PI
    ? { title, detail: `${passed} Each step now rotates away from the secret.` }
    : {
        title,
        detail: `${passed} The chance rises and falls in waves, so more steps can help or hurt.`,
      };
}

function Result({ measurement }: { measurement: MeasureResponse }) {
  const multi = measurement.shots > 1;
  const good = multi ? measurement.success_rate >= 0.5 : measurement.success;
  const sample = measurement.sampled_decoded;
  const title = multi
    ? `${formatCount(measurement.success_rate * measurement.shots)} of ${formatCount(measurement.shots)} shots gave the secret`
    : `Measured ${sample}: ${good ? "that is the secret" : "not the secret"}`;

  return (
    <div
      className={`flex items-start gap-2.5 rounded-[6px] px-3.5 py-3 ${
        good ? "bg-quantum-soft text-quantum-deep" : "bg-danger-soft text-danger"
      }`}
    >
      {good ? (
        <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <p className="text-[0.9375rem] font-semibold">{title}</p>
        <p className="mt-0.5 text-sm">
          {multi && <>First shot: {sample}, </>}
          <span className="break-all font-mono">|{measurement.sampled_bitstring}⟩</span> at
          iteration {formatCount(measurement.iteration)}
        </p>
      </div>
    </div>
  );
}

export function OverRotationStage({
  frame,
  ideal,
  manualIndex,
  totalFrames,
  isRunning,
  measurement,
  isMeasuring,
  onStep,
  onMeasure,
}: OverRotationStageProps) {
  const { title, detail } = headline(frame, isRunning, ideal);
  const hasFrames = totalFrames > 0;
  const atStart = manualIndex <= 0;
  const atEnd = manualIndex >= totalFrames - 1;
  const shown = frame?.iteration ?? manualIndex;

  return (
    <section aria-labelledby="over-rotation-title">
      <h2 id="over-rotation-title" className="text-2xl font-semibold leading-tight">
        {title}
      </h2>
      <p className="mt-1 max-w-[70ch] text-[0.9375rem] text-muted">{detail}</p>

      <div className="mt-6 grid gap-6 md:grid-cols-2 md:items-center">
        <RotationDial
          frame={frame}
          ideal={ideal}
          extent="full"
          className="mx-auto w-full max-w-72 md:mx-0"
        />

        <div className="space-y-4">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="iteration-range" className="text-sm font-semibold">
                Iteration
              </label>
              <span className="text-sm text-muted">{formatCount(shown)}</span>
            </div>
            <input
              id="iteration-range"
              type="range"
              min={0}
              max={Math.max(0, totalFrames - 1)}
              step={1}
              value={manualIndex}
              disabled={!hasFrames}
              onChange={(e) => onStep(Number(e.target.value) - manualIndex)}
              className="mt-2 w-full"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn"
                onClick={() => onStep(-1)}
                disabled={!hasFrames || atStart}
              >
                Back 1
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onStep(1)}
                disabled={!hasFrames || atEnd}
              >
                Forward 1
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onStep(5)}
                disabled={!hasFrames || atEnd}
              >
                Forward 5
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="Measure"
            className="flex flex-wrap gap-2 border-t border-line pt-4"
          >
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onMeasure(1)}
              disabled={!hasFrames || isRunning || isMeasuring}
            >
              {isMeasuring ? "Measuring…" : "Measure once"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onMeasure(100)}
              disabled={!hasFrames || isRunning || isMeasuring}
            >
              {isMeasuring ? "Measuring…" : "Measure 100 times"}
            </button>
          </div>

          <div aria-live="polite">
            {measurement && <Result measurement={measurement} />}
          </div>

          <p className="max-w-[70ch] text-xs text-muted">
            Each measurement is a real sampled collapse of the simulated register, so the same
            iteration can give different answers.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <ShotHistogram measurement={measurement} frame={frame} />
      </div>
    </section>
  );
}
