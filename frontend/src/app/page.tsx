"use client";

import { useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { CandidateTable } from "@/components/CandidateTable";
import { CircuitPanel } from "@/components/CircuitPanel";
import { DetailTabs } from "@/components/DetailTabs";
import { HardwareCostPanel } from "@/components/HardwareCostPanel";
import { NoiseStage } from "@/components/NoiseStage";
import { OverRotationStage } from "@/components/OverRotationStage";
import { QueryLog } from "@/components/QueryLog";
import { RaceStage } from "@/components/RaceStage";
import { RotationDial } from "@/components/RotationDial";
import { SettingsPanel } from "@/components/SettingsPanel";
import { TrajectoryChart } from "@/components/TrajectoryChart";
import { useCrackSocket } from "@/hooks/useCrackSocket";
import {
  NOISE_OPTIONS,
  type RunConfig,
  formatErrorScale,
  optimalIterations,
  passwordError,
  simulatedQubits,
} from "@/lib/grover";
import type { CharsetMode, CrackFrame, GameMode, NoiseProfile } from "@/types/quantum";

const MODES: Array<{ value: GameMode; label: string }> = [
  { value: "RACE", label: "Race" },
  { value: "OVER_ROTATION", label: "Over-rotation" },
  { value: "NOISE_THRESHOLD", label: "Noise threshold" },
];

const DEFAULT_MAX_NOISY_QUBITS = 8;
const NO_FRAMES: CrackFrame[] = [];

export default function QuantumCrackerPage() {
  const [gameMode, setGameMode] = useState<GameMode>("RACE");
  const [password, setPassword] = useState("427");
  const [charset, setCharset] = useState<CharsetMode>("PIN");
  const [noiseProfile, setNoiseProfile] = useState<NoiseProfile>("IDEAL");
  const [errorScale, setErrorScale] = useState(1);
  const [playbackDelayMs, setPlaybackDelayMs] = useState(50);
  const [customMaxIters, setCustomMaxIters] = useState("");
  const [run, setRun] = useState<RunConfig | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  const {
    wsStatus,
    health,
    frames: allFrames,
    currentFrame,
    isRunning,
    error,
    manualFrames,
    manualIndex,
    measurement,
    isMeasuring,
    startCrack,
    stopCrack,
    stepManual,
    measureManual,
  } = useCrackSocket();

  // Results belong to the mode that produced them.
  const ownsRun = run !== null && run.mode === gameMode;
  const frame = ownsRun ? currentFrame : null;
  const frames = ownsRun ? allFrames : NO_FRAMES;

  const peakProbability = useMemo(
    () => frames.reduce((max, f) => Math.max(max, f.target_probability), 0),
    [frames]
  );

  const finalMetrics = useMemo(() => {
    // In manual mode `frames` is sliced to the step being viewed, so the
    // metrics-bearing final frame lives only in the buffered trajectory. The
    // circuit is the same at every iteration, so either source is correct.
    for (const list of [frames, ownsRun ? manualFrames : NO_FRAMES]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].circuit_metrics) return list[i].circuit_metrics ?? null;
      }
    }
    return null;
  }, [frames, manualFrames, ownsRun]);

  const isNoisy = noiseProfile !== "IDEAL";
  const maxNoisyQubits = health?.max_noisy_qubits ?? DEFAULT_MAX_NOISY_QUBITS;
  const qubits = simulatedQubits(password, charset);
  const overNoisyCap = isNoisy && errorScale > 0 && qubits > maxNoisyQubits;
  const secretError = passwordError(password, charset);
  const parsedMax = customMaxIters.trim() ? Number(customMaxIters) : undefined;
  const capError =
    parsedMax !== undefined && !(Number.isInteger(parsedMax) && parsedMax >= 1 && parsedMax <= 400)
      ? "Use a whole number from 1 to 400."
      : null;
  const canRun = !secretError && !capError && !overNoisyCap;

  const launch = (mode: GameMode, secret: string, maxIterations?: number) => {
    const manual = mode === "OVER_ROTATION";
    setRun({ mode, password: secret, charset, noiseProfile, errorScale, maxIterations });
    startCrack(
      {
        password: secret,
        charset,
        noise_profile: noiseProfile,
        error_scale: errorScale,
        max_iterations: maxIterations,
        playback_delay_ms: manual ? 0 : playbackDelayMs,
        over_rotate: manual,
      },
      manual
    );
  };

  const handleRun = () => {
    launch(gameMode, password, parsedMax);
    // On small screens the results sit below the settings.
    if (window.matchMedia("(max-width: 1023px)").matches) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      stageRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
    }
  };

  const handleModeChange = (mode: GameMode) => {
    if (mode === gameMode) return;
    setGameMode(mode);
    if (mode === "NOISE_THRESHOLD") {
      // Noisy runs are capped at max_noisy_qubits; fall back to a target that fits.
      if (noiseProfile === "IDEAL") setNoiseProfile("HIGH_NOISE_STRESS");
      if (qubits > maxNoisyQubits) {
        setPassword("42");
        setCharset("PIN");
      }
    }
    if (mode === "OVER_ROTATION") {
      const nextPw = password.length > 2 && charset === "PIN" ? "42" : password;
      if (nextPw !== password) setPassword(nextPw);
      const tooWide = isNoisy && errorScale > 0 && simulatedQubits(nextPw, charset) > maxNoisyQubits;
      if (!passwordError(nextPw, charset) && !tooWide) launch(mode, nextPw);
    }
  };

  const previewOptimal = optimalIterations(qubits);
  const optimal = frame?.optimal_iteration ?? previewOptimal;
  const totalIterations = (ownsRun && run.maxIterations) || optimal;
  const horizon =
    gameMode === "OVER_ROTATION" ? Math.max(1, manualFrames.length - 1) : totalIterations;
  const runCharset = run?.charset ?? charset;
  const runIsIdeal = !run || run.noiseProfile === "IDEAL" || run.errorScale === 0;

  const runNoiseLabel = NOISE_OPTIONS.find((n) => n.value === run?.noiseProfile)?.label ?? "";
  const settingsChanged =
    ownsRun &&
    (run.password !== password ||
      run.charset !== charset ||
      run.noiseProfile !== noiseProfile ||
      run.errorScale !== errorScale ||
      run.maxIterations !== parsedMax);

  // Health is only read once on load, so a failed socket must override it.
  const connected =
    wsStatus === "open" || (health !== null && !(wsStatus === "closed" && error !== null));

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line px-4 py-2.5 sm:px-6">
        <h1 className="text-lg font-semibold">Quantum Cracker</h1>
        <nav aria-label="Mode" className="order-last flex w-full gap-1 sm:order-none sm:w-auto">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={gameMode === m.value}
              disabled={isRunning && gameMode !== m.value}
              title={isRunning && gameMode !== m.value ? "Stop the run to switch" : undefined}
              onClick={() => handleModeChange(m.value)}
              className="tab"
            >
              {m.label}
            </button>
          ))}
        </nav>
        <p className="ml-auto inline-flex items-center gap-1.5 text-sm text-muted">
          {connected ? (
            <CircleCheck className="h-4 w-4 text-quantum" aria-hidden="true" />
          ) : (
            <CircleAlert className="h-4 w-4" aria-hidden="true" />
          )}
          {connected ? "Simulator ready" : "Waiting for simulator"}
        </p>
      </header>

      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside
          aria-label="Settings"
          className="border-b border-line bg-rail p-4 sm:p-6 lg:border-b-0 lg:border-r"
        >
          <SettingsPanel
            mode={gameMode}
            password={password}
            charset={charset}
            noiseProfile={noiseProfile}
            errorScale={errorScale}
            maxIterations={customMaxIters}
            playbackDelayMs={playbackDelayMs}
            qubits={qubits}
            maxNoisyQubits={maxNoisyQubits}
            secretError={secretError}
            capError={capError}
            overNoisyCap={overNoisyCap}
            isRunning={isRunning}
            canRun={canRun}
            error={error}
            frame={frame}
            health={health}
            onTargetChange={(nextPassword, nextCharset) => {
              setPassword(nextPassword);
              setCharset(nextCharset);
            }}
            onNoiseProfileChange={setNoiseProfile}
            onErrorScaleChange={setErrorScale}
            onMaxIterationsChange={setCustomMaxIters}
            onPlaybackDelayChange={setPlaybackDelayMs}
            onRun={handleRun}
            onStop={stopCrack}
          />
        </aside>

        <main ref={stageRef} className="w-full max-w-6xl space-y-8 p-4 py-6 sm:p-8">
          {gameMode === "RACE" && (
            <RaceStage
              frame={frame}
              charset={runCharset}
              isRunning={isRunning}
              totalIterations={totalIterations}
              expectedClassical={2 ** qubits / 2}
              expectedQuantum={previewOptimal}
              noiseNote={
                run && !runIsIdeal
                  ? `Noisy run: ${runNoiseLabel} at ×${formatErrorScale(run.errorScale)} of its stated error rates.`
                  : null
              }
            />
          )}
          {gameMode === "OVER_ROTATION" && (
            <OverRotationStage
              frame={frame}
              ideal={runIsIdeal}
              manualIndex={manualIndex}
              totalFrames={ownsRun ? manualFrames.length : 0}
              isRunning={isRunning}
              measurement={ownsRun ? measurement : null}
              isMeasuring={isMeasuring}
              onStep={stepManual}
              onMeasure={measureManual}
            />
          )}
          {gameMode === "NOISE_THRESHOLD" && (
            <NoiseStage
              frame={frame}
              peakProbability={peakProbability}
              isRunning={isRunning}
              profileLabel={NOISE_OPTIONS.find((n) => n.value === noiseProfile)?.label ?? ""}
              isNoisy={isNoisy}
              errorScale={errorScale}
              onErrorScaleChange={setErrorScale}
              runErrorScale={ownsRun ? run.errorScale : null}
              runProfileLabel={runNoiseLabel}
              stale={settingsChanged}
              canRun={canRun}
              onRun={handleRun}
              onStop={stopCrack}
            />
          )}

          <div
            className={`grid gap-8 border-t border-line pt-6 ${
              gameMode === "OVER_ROTATION" ? "" : "md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
            }`}
          >
            <TrajectoryChart
              frames={frames}
              numQubits={frame?.num_qubits ?? qubits}
              optimalIteration={optimal}
              ideal={frame ? runIsIdeal : !isNoisy || errorScale === 0}
              horizon={horizon}
              hideFuture={gameMode === "OVER_ROTATION"}
            />
            {gameMode !== "OVER_ROTATION" && (
              <figure>
                <h3 className="text-sm font-semibold">State rotation</h3>
                <RotationDial
                  frame={frame}
                  ideal={runIsIdeal}
                  className="mt-2 w-full max-w-72"
                />
                <figcaption className="mt-1 text-xs text-muted">
                  {runIsIdeal
                    ? "Each iteration turns the state by 2θ. Straight up is the secret."
                    : "Effective angle under noise. Straight up is the secret."}
                </figcaption>
              </figure>
            )}
          </div>

          <div className="border-t border-line pt-6">
            <DetailTabs
              tabs={[
                { id: "candidates", label: "Candidates", content: <CandidateTable frame={frame} /> },
                {
                  id: "log",
                  label: "Query log",
                  content: <QueryLog frames={frames} charset={runCharset} />,
                },
                { id: "circuit", label: "Circuit", content: <CircuitPanel metrics={finalMetrics} /> },
                {
                  id: "cost",
                  label: "Hardware cost",
                  content: (
                    <HardwareCostPanel
                      metrics={finalMetrics}
                      classical={frame?.classical_progress ?? null}
                    />
                  ),
                },
              ]}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
