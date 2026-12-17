"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CrackFrame,
  CrackRequest,
  ErrorFrame,
  HealthResponse,
  MeasureRequest,
  MeasureResponse,
} from "@/types/quantum";

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8000/ws/crack";
const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const HEALTH_RETRY_MS = 3000;

export function useCrackSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const manualBufferRef = useRef<boolean>(false);
  const lastRequestRef = useRef<CrackRequest | null>(null);
  /** A run or measurement is waiting for the backend. */
  const busyRef = useRef(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [frames, setFrames] = useState<CrackFrame[]>([]);
  const [currentFrame, setCurrentFrame] = useState<CrackFrame | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual Over-Rotation state
  const [manualFrames, setManualFrames] = useState<CrackFrame[]>([]);
  const [manualIndex, setManualIndex] = useState(0);
  const [measurement, setMeasurement] = useState<MeasureResponse | null>(null);
  const [isMeasuring, setIsMeasuring] = useState(false);

  // Ask until the backend answers: on load, and again after losing it.
  useEffect(() => {
    if (health !== null) return;
    let active = true;
    const check = () =>
      fetch(`${API_URL}/api/health`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: HealthResponse | null) => {
          if (active && data) setHealth(data);
        })
        .catch(() => {
          // Backend is not up yet
        });
    check();
    const timer = setInterval(check, HEALTH_RETRY_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [health]);

  /**
   * Open a new socket, replacing any current one. Every handler ignores a socket
   * that has been replaced, so a late event can never touch the run after it.
   */
  const openSocket = useCallback((): Promise<WebSocket> => {
    return new Promise((resolve, reject) => {
      wsRef.current?.close();
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      const isCurrent = () => wsRef.current === ws;

      ws.onopen = () => resolve(ws);
      ws.onclose = () => {
        reject(new Error("WebSocket closed"));
        if (!isCurrent()) return;
        // Not closed by us: the backend went away.
        wsRef.current = null;
        setHealth(null);
        setIsRunning(false);
        setIsMeasuring(false);
        if (busyRef.current) {
          busyRef.current = false;
          setError(
            "Lost the connection to the simulator. Check that the backend is running on port 8000, then try again."
          );
        }
      };
      ws.onmessage = (event) => {
        if (!isCurrent()) return;
        const msg: CrackFrame | MeasureResponse | ErrorFrame = JSON.parse(event.data);
        if ("error" in msg) {
          busyRef.current = false;
          setError(msg.error);
          setIsRunning(false);
          setIsMeasuring(false);
          return;
        }
        if ("type" in msg && msg.type === "measurement") {
          busyRef.current = false;
          setMeasurement(msg);
          setIsMeasuring(false);
          return;
        }
        const frame = msg as CrackFrame;
        if (frame.is_final) busyRef.current = false;
        if (manualBufferRef.current) {
          setManualFrames((prev) => {
            const next = [...prev, frame];
            if (prev.length === 0) {
              setCurrentFrame(frame);
              setFrames([frame]);
            }
            return next;
          });
          if (frame.is_final) {
            setIsRunning(false);
          }
        } else {
          setCurrentFrame(frame);
          setFrames((prev) => [...prev, frame]);
          if (frame.is_final) {
            setIsRunning(false);
          }
        }
      };
    });
  }, []);

  const closeSocket = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    busyRef.current = false;
    ws?.close();
  }, []);

  useEffect(() => closeSocket, [closeSocket]);

  const startCrack = useCallback(
    async (req: CrackRequest, manualMode = false) => {
      setError(null);
      setMeasurement(null);
      setIsMeasuring(false);
      setFrames([]);
      setCurrentFrame(null);
      setManualFrames([]);
      setManualIndex(0);
      manualBufferRef.current = manualMode;
      lastRequestRef.current = req;
      setIsRunning(true);
      busyRef.current = true;

      try {
        // A fresh socket per run: closing the old one also cancels its simulation.
        const ws = await openSocket();
        ws.send(JSON.stringify(req));
      } catch {
        // The socket's onclose has already reported it.
      }
    },
    [openSocket]
  );

  const stopCrack = useCallback(() => {
    closeSocket();
    setIsRunning(false);
    setIsMeasuring(false);
  }, [closeSocket]);

  const stepManual = useCallback(
    (delta: number) => {
      if (manualFrames.length === 0) return;
      const nextIdx = Math.min(manualFrames.length - 1, Math.max(0, manualIndex + delta));
      setManualIndex(nextIdx);
      setCurrentFrame(manualFrames[nextIdx]);
      setFrames(manualFrames.slice(0, nextIdx + 1));
      setMeasurement(null);
    },
    [manualFrames, manualIndex]
  );

  // Real measurement: the backend re-simulates the circuit to this iteration
  // and samples `shots` outcomes under the same noise settings.
  const measureManual = useCallback(
    async (shots = 1) => {
      const frame = manualFrames[manualIndex] ?? currentFrame;
      const req = lastRequestRef.current;
      if (!frame || !req) return;

      const msg: MeasureRequest = {
        action: "measure",
        password: req.password,
        charset: req.charset,
        iteration: frame.iteration,
        noise_profile: req.noise_profile,
        error_scale: req.error_scale,
        shots,
      };
      setError(null);
      setMeasurement(null);
      setIsMeasuring(true);
      busyRef.current = true;
      try {
        const open = wsRef.current?.readyState === WebSocket.OPEN ? wsRef.current : null;
        const ws = open ?? (await openSocket());
        ws.send(JSON.stringify(msg));
      } catch {
        // The socket's onclose has already reported it.
      }
    },
    [manualFrames, manualIndex, currentFrame, openSocket]
  );

  return {
    health,
    frames,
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
  };
}
