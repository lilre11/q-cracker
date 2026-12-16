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

export function useCrackSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const manualBufferRef = useRef<boolean>(false);
  const lastRequestRef = useRef<CrackRequest | null>(null);

  const [wsStatus, setWsStatus] = useState<"connecting" | "open" | "closed">("closed");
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

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/api/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HealthResponse | null) => {
        if (active && data) setHealth(data);
      })
      .catch(() => {
        // Backend may not be up yet
      });
    return () => {
      active = false;
    };
  }, []);

  const ensureSocket = useCallback((): Promise<WebSocket> => {
    return new Promise((resolve, reject) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        resolve(wsRef.current);
        return;
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
      setWsStatus("connecting");
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus("open");
        resolve(ws);
      };
      ws.onerror = () => {
        setWsStatus("closed");
        setIsRunning(false);
        setError("WebSocket connection failed. Ensure FastAPI is running on port 8000.");
        reject(new Error("WebSocket connection failed"));
      };
      ws.onclose = () => {
        setWsStatus("closed");
        setIsRunning(false);
        setIsMeasuring(false);
      };
      ws.onmessage = (event) => {
        const msg: CrackFrame | MeasureResponse | ErrorFrame = JSON.parse(event.data);
        if ("error" in msg) {
          setError(msg.error);
          setIsRunning(false);
          setIsMeasuring(false);
          return;
        }
        if ("type" in msg && msg.type === "measurement") {
          setMeasurement(msg);
          setIsMeasuring(false);
          return;
        }
        const frame = msg as CrackFrame;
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

  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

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

      try {
        const ws = await ensureSocket();
        ws.send(JSON.stringify(req));
      } catch {
        setIsRunning(false);
      }
    },
    [ensureSocket]
  );

  const stopCrack = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    setWsStatus("closed");
    setIsRunning(false);
    setIsMeasuring(false);
  }, []);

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
      try {
        const ws = await ensureSocket();
        ws.send(JSON.stringify(msg));
      } catch {
        setIsMeasuring(false);
      }
    },
    [manualFrames, manualIndex, currentFrame, ensureSocket]
  );

  return {
    wsStatus,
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
