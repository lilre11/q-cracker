import { Play, Square } from "lucide-react";
import type { CharsetMode, CrackFrame, GameMode, HealthResponse, NoiseProfile } from "@/types/quantum";
import {
  CHARSET_OPTIONS,
  ERROR_SCALES,
  NOISE_OPTIONS,
  PRESETS,
  formatCount,
  formatErrorScale,
  simulatedPart,
} from "@/lib/grover";

interface SettingsPanelProps {
  mode: GameMode;
  password: string;
  charset: CharsetMode;
  noiseProfile: NoiseProfile;
  errorScale: number;
  maxIterations: string;
  playbackDelayMs: number;
  qubits: number;
  maxNoisyQubits: number;
  secretError: string | null;
  capError: string | null;
  overNoisyCap: boolean;
  isRunning: boolean;
  canRun: boolean;
  error: string | null;
  frame: CrackFrame | null;
  health: HealthResponse | null;
  onTargetChange: (password: string, charset: CharsetMode) => void;
  onNoiseProfileChange: (profile: NoiseProfile) => void;
  onErrorScaleChange: (scale: number) => void;
  onMaxIterationsChange: (value: string) => void;
  onPlaybackDelayChange: (ms: number) => void;
  onRun: () => void;
  onStop: () => void;
}

const LABEL = "mb-1 block text-sm font-semibold";

export function SettingsPanel(props: SettingsPanelProps) {
  const { mode, password, charset, noiseProfile, errorScale, qubits, isRunning, frame, health } =
    props;
  const isNoisy = noiseProfile !== "IDEAL";
  const simulated = simulatedPart(password, charset);
  const noise = NOISE_OPTIONS.find((n) => n.value === noiseProfile);

  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!isRunning && props.canRun) props.onRun();
        }}
      >
        <div>
          <label htmlFor="secret" className={LABEL}>
            Secret
          </label>
          <input
            id="secret"
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            value={password}
            onChange={(e) => props.onTargetChange(e.target.value, charset)}
            aria-invalid={props.secretError !== null}
            aria-describedby="secret-help"
            className="field"
          />
          <p
            id="secret-help"
            className={`mt-1 text-xs ${props.secretError ? "text-danger" : "text-muted"}`}
          >
            {props.secretError ??
              `${simulated === password ? "Simulated" : `Only the first ${simulated.length} characters (${simulated}) are simulated,`} on ${qubits} qubits: ${formatCount(2 ** qubits)} possible keys.`}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Example secrets">
            {PRESETS.map((p) => {
              const selected = p.password === password && p.charset === charset;
              return (
                <button
                  key={p.password}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Use ${p.password}, ${p.qubits} qubits`}
                  title={`${p.qubits} qubits`}
                  onClick={() => props.onTargetChange(p.password, p.charset)}
                  className={`min-h-8 rounded-md border px-2.5 text-sm ${
                    selected
                      ? "border-quantum bg-quantum-soft text-quantum-deep"
                      : "border-control bg-white hover:bg-track"
                  }`}
                >
                  {p.password}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="charset" className={LABEL}>
            Characters
          </label>
          <select
            id="charset"
            value={charset}
            onChange={(e) => props.onTargetChange(password, e.target.value as CharsetMode)}
            className="field"
          >
            {CHARSET_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="noise" className={LABEL}>
            Hardware noise
          </label>
          <select
            id="noise"
            value={noiseProfile}
            onChange={(e) => props.onNoiseProfileChange(e.target.value as NoiseProfile)}
            aria-describedby="noise-help"
            className="field"
          >
            {NOISE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <p id="noise-help" className="mt-1 text-xs text-muted">
            {noise?.desc}
            {isNoisy && ` Rates at ×1. Limited to ${props.maxNoisyQubits} qubits.`}
          </p>
          {props.overNoisyCap && (
            <div className="mt-2 rounded-md bg-danger-soft p-2.5 text-xs text-danger">
              <p>
                This secret uses {qubits} qubits. Noisy runs stop at {props.maxNoisyQubits}, because
                their cost grows as 4ⁿ.
              </p>
              <button
                type="button"
                onClick={() => props.onTargetChange("42", "PIN")}
                className="mt-1 py-1 font-semibold underline underline-offset-2"
              >
                Use 42 instead (8 qubits)
              </button>
            </div>
          )}
        </div>

        {isNoisy && mode !== "NOISE_THRESHOLD" && (
          <div>
            <label htmlFor="rail-scale" className={LABEL}>
              Error scale ×{formatErrorScale(errorScale)}
            </label>
            <input
              id="rail-scale"
              type="range"
              min={0}
              max={ERROR_SCALES.length - 1}
              step={1}
              value={Math.max(0, ERROR_SCALES.indexOf(errorScale))}
              aria-valuetext={`×${formatErrorScale(errorScale)}`}
              onChange={(e) => props.onErrorScaleChange(ERROR_SCALES[Number(e.target.value)])}
              className="w-full"
            />
            <p className="text-xs text-muted">0 is noiseless, 1 is the published error rate.</p>
          </div>
        )}

        <div>
          <label htmlFor="cap" className={LABEL}>
            Iteration limit
          </label>
          <input
            id="cap"
            type="number"
            min={1}
            max={400}
            value={props.maxIterations}
            onChange={(e) => props.onMaxIterationsChange(e.target.value)}
            placeholder={mode === "OVER_ROTATION" ? "Auto" : "Auto (best iteration)"}
            aria-invalid={props.capError !== null}
            aria-describedby={props.capError ? "cap-error" : undefined}
            className="field"
          />
          {props.capError && (
            <p id="cap-error" className="mt-1 text-xs text-danger">
              {props.capError}
            </p>
          )}
        </div>

        {mode !== "OVER_ROTATION" && (
          <div>
            <label htmlFor="delay" className={LABEL}>
              Pause per iteration: {props.playbackDelayMs} ms
            </label>
            <input
              id="delay"
              type="range"
              min={0}
              max={250}
              step={10}
              value={props.playbackDelayMs}
              onChange={(e) => props.onPlaybackDelayChange(Number(e.target.value))}
              className="w-full"
            />
          </div>
        )}

        {/* The noise view has its own run button, next to the error scale. */}
        {mode === "NOISE_THRESHOLD" ? null : isRunning ? (
          // Distinct keys: a reused DOM button would become type="submit" during the
          // Stop click, and the browser would then submit the form and restart the run.
          <button key="stop" type="button" onClick={props.onStop} className="btn w-full">
            <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            Stop
          </button>
        ) : (
          <button
            key="run"
            type="submit"
            disabled={!props.canRun}
            className="btn btn-primary w-full"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            {mode === "RACE" ? "Start race" : "Load iterations"}
          </button>
        )}
      </form>

      {props.error && (
        <p role="alert" className="rounded-md bg-danger-soft p-2.5 text-sm text-danger">
          {props.error}
        </p>
      )}

      <div className="space-y-2 border-t border-line pt-4 text-xs text-muted">
        <h2 className="text-sm font-semibold text-ink">What the engine sees</h2>
        <p className="break-all font-mono text-sm text-ink">
          {frame ? `${frame.digest_bitstring} = ${frame.digest}` : "No digest yet"}
        </p>
        <p>
          Only this digest, never the secret. It must search for a key that hashes to it. The
          referee uses the secret only to score the result.
        </p>
        <p>The hash is a toy reversible permutation, not SHA-256.</p>
        {health && (
          <p>
            Qiskit Aer {health.aer_version}, {health.cpu_threads} threads, {health.cipher_rounds}{" "}
            hash rounds.
          </p>
        )}
      </div>
    </div>
  );
}
