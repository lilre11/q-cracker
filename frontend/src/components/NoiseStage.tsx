import { Play, Square } from "lucide-react";
import type { CrackFrame } from "@/types/quantum";
import { ERROR_SCALES, formatErrorScale, formatPercent } from "@/lib/grover";

interface NoiseStageProps {
  /** The last run's frame; it used runErrorScale, not necessarily the slider value. */
  frame: CrackFrame | null;
  peakProbability: number;
  isRunning: boolean;
  /** The run ended because of an error rather than the Stop button. */
  interrupted: boolean;
  profileLabel: string;
  isNoisy: boolean;
  /** The slider's current value. */
  errorScale: number;
  onErrorScaleChange: (scale: number) => void;
  /** The scale the last run used, or null before the first run. */
  runErrorScale: number | null;
  /** The noise profile the last run used. */
  runProfileLabel: string;
  /** The settings no longer match the last run. */
  stale: boolean;
  canRun: boolean;
  onRun: () => void;
  onStop: () => void;
}

function headline({
  frame,
  peakProbability,
  isRunning,
  interrupted,
  isNoisy,
  runErrorScale,
  runProfileLabel,
}: NoiseStageProps): { title: string; detail: string } {
  if (!isNoisy) {
    return {
      title: "Pick a noise profile to test",
      detail:
        "Choose a noise profile in the settings. Without noise, Grover always works, so there is no threshold to find.",
    };
  }
  if (!frame) {
    return isRunning
      ? {
          title: "Preparing the simulation",
          detail: "Noisy runs are slower than ideal ones, so the first iteration can take a while.",
        }
      : {
          title: "How much better must hardware get?",
          detail:
            "Noise wears the search down as it runs. Pick an error scale below and run it: a lower scale stands for better hardware.",
        };
  }

  const peak = formatPercent(peakProbability);
  const at =
    runErrorScale === null ? "" : ` at ×${formatErrorScale(runErrorScale)} (${runProfileLabel})`;

  if (isRunning) {
    return {
      title: `Peak so far ${peak}${at}`,
      detail: "The highest chance of measuring the secret seen in this run.",
    };
  }
  if (!frame.is_final) {
    return {
      title: `${interrupted ? "Interrupted" : "Stopped"}. Peak so far ${peak}${at}`,
      detail: "The run ended before its last iteration.",
    };
  }
  if (peakProbability < 0.5) {
    return {
      title: `Grover fails${at}`,
      detail: `Peak chance of the secret was ${peak}. Lower the scale to look for the threshold.`,
    };
  }
  return {
    title: `Grover works${at}`,
    detail: `Peak chance of the secret was ${peak}. Raise the scale to find where it breaks.`,
  };
}

function nearestIndex(scale: number): number {
  let best = 0;
  ERROR_SCALES.forEach((s, i) => {
    if (Math.abs(s - scale) < Math.abs(ERROR_SCALES[best] - scale)) best = i;
  });
  return best;
}

export function NoiseStage(props: NoiseStageProps) {
  const {
    frame,
    peakProbability,
    isRunning,
    profileLabel,
    isNoisy,
    errorScale,
    onErrorScaleChange,
    runErrorScale,
    runProfileLabel,
    stale,
    canRun,
    onRun,
    onStop,
  } = props;
  const { title, detail } = headline(props);
  const value = formatErrorScale(errorScale);

  return (
    <section aria-labelledby="noise-title">
      <h2 id="noise-title" className="text-2xl font-semibold leading-tight">
        {title}
      </h2>
      <p className="mt-1 max-w-[70ch] text-[0.9375rem] text-muted">{detail}</p>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="error-scale-range" className="text-sm font-semibold">
            Error scale ×{value} ({profileLabel})
          </label>
          <input
            id="error-scale-range"
            type="range"
            min={0}
            max={ERROR_SCALES.length - 1}
            step={1}
            value={nearestIndex(errorScale)}
            disabled={!isNoisy}
            aria-valuetext={`Error scale ×${value}`}
            onChange={(e) => onErrorScaleChange(ERROR_SCALES[Number(e.target.value)])}
            className="mt-2 block w-full"
          />
          <div className="mt-1 flex justify-between text-xs text-muted">
            <span>0, noiseless</span>
            <span>1.5</span>
          </div>
        </div>
        {isRunning ? (
          <button key="stop" type="button" className="btn sm:shrink-0" onClick={onStop}>
            <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            Stop
          </button>
        ) : (
          <button
            key="run"
            type="button"
            className="btn btn-primary sm:shrink-0"
            onClick={onRun}
            disabled={!canRun}
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            Run at ×{value}
          </button>
        )}
      </div>
      <p className="mt-2 max-w-[70ch] text-xs text-muted">
        ×1 is the hardware&apos;s published error rate. Grover usually starts to work somewhere below
        ×0.05, so the steps are roughly logarithmic.
      </p>

      {frame && isNoisy && (
        <div className="mt-8">
          <p className="text-sm">
            <span className="font-semibold text-quantum">Peak chance of the secret</span>{" "}
            <span className="text-muted">
              {formatPercent(peakProbability)}
              {runErrorScale !== null &&
                ` at ×${formatErrorScale(runErrorScale)} (${runProfileLabel})`}
            </span>
          </p>
          <div className="relative mt-1.5">
            <div
              role="meter"
              aria-label="Peak chance of measuring the secret"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(peakProbability * 100)}
              aria-valuetext={formatPercent(peakProbability)}
              className="h-5 overflow-hidden rounded-[3px] bg-track"
            >
              <div
                className="h-full rounded-[3px] bg-quantum"
                style={{
                  width: `${Math.min(100, peakProbability * 100)}%`,
                  minWidth: peakProbability > 0 ? 3 : 0,
                }}
              />
            </div>
            <div
              className="pointer-events-none absolute -bottom-1 -top-1 left-1/2 w-0.5 -translate-x-1/2 bg-ink"
              aria-hidden="true"
            />
          </div>
          <div className="relative mt-1.5 h-4 border-t border-control pt-1.5 text-xs text-muted">
            <span className="absolute left-0">0%</span>
            <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">
              50%, even odds
            </span>
            <span className="absolute right-0">100%</span>
          </div>
          <p className="mt-6 max-w-[70ch] text-xs text-muted">
            Guessing at random would find the secret {formatPercent(1 / 2 ** frame.num_qubits)} of
            the time.
            {stale &&
              " The settings have changed since this run. Run again to test them."}
          </p>
        </div>
      )}
    </section>
  );
}
