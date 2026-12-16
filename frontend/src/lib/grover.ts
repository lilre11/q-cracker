import type { CharsetMode, CrackFrame, GameMode, NoiseProfile } from "@/types/quantum";

/** The settings a run was started with, so results never mix with later edits. */
export interface RunConfig {
  mode: GameMode;
  password: string;
  charset: CharsetMode;
  noiseProfile: NoiseProfile;
  errorScale: number;
  maxIterations?: number;
}

export const PRESETS: Array<{ password: string; charset: CharsetMode; qubits: number }> = [
  { password: "7", charset: "PIN", qubits: 4 },
  { password: "42", charset: "PIN", qubits: 8 },
  { password: "427", charset: "PIN", qubits: 12 },
  { password: "cat", charset: "ALPHANUM_LOWER", qubits: 15 },
  { password: "Secr3t!", charset: "FULL_ASCII_EXTRAPOLATED", qubits: 16 },
];

export const CHARSET_OPTIONS: Array<{ value: CharsetMode; label: string }> = [
  { value: "PIN", label: "PIN digits (4 bits each)" },
  { value: "ALPHANUM_LOWER", label: "a-z and 0-5 (5 bits each)" },
  { value: "FULL_ASCII_EXTRAPOLATED", label: "Full ASCII (8 bits each)" },
];

export const NOISE_OPTIONS: Array<{ value: NoiseProfile; label: string; desc: string }> = [
  { value: "IDEAL", label: "Ideal, no noise", desc: "Follows sin²((2k+1)θ) exactly." },
  {
    value: "TRAPPED_ION",
    label: "Trapped ion",
    desc: "0.3% two-qubit error, T1 10 s, T2 1 s.",
  },
  {
    value: "NISQ_SUPERCONDUCTING",
    label: "NISQ superconducting",
    desc: "1.2% CX error, T1 100 µs, 2% readout error.",
  },
  {
    value: "HIGH_NOISE_STRESS",
    label: "High noise stress",
    desc: "3.0% two-qubit depolarizing error. Decoheres fast.",
  },
];

// Roughly logarithmic. A linear slider cannot reach the region that matters:
// superconducting rates only stop destroying the search below about x0.01.
export const ERROR_SCALES: number[] = [
  0, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5,
];

export function formatErrorScale(scale: number): string {
  if (scale === 0) return "0";
  return scale < 0.01 ? scale.toFixed(3) : scale.toFixed(2);
}

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** Probability (0..1) as a percentage. Never rounds a non-certain result up to 100%. */
export function formatPercent(p: number): string {
  const pct = p * 100;
  if (pct > 99.99 && pct < 100) return ">99.99%";
  if (pct > 0 && pct < 0.01) return "<0.01%";
  return `${pct.toFixed(2)}%`;
}

// Mirrors the backend encoder's truncation.
const ENCODING: Record<CharsetMode, { maxChars: number; bits: number }> = {
  PIN: { maxChars: 4, bits: 4 },
  ALPHANUM_LOWER: { maxChars: 3, bits: 5 },
  FULL_ASCII_EXTRAPOLATED: { maxChars: 2, bits: 8 },
};

/** The leading characters the simulator actually searches for. */
export function simulatedPart(password: string, charset: CharsetMode): string {
  return password.slice(0, ENCODING[charset].maxChars);
}

/** Qubits the simulator actually uses for a password. */
export function simulatedQubits(password: string, charset: CharsetMode): number {
  return simulatedPart(password, charset).length * ENCODING[charset].bits;
}

/** Mirrors the backend encoder's input rules. Returns null when valid. */
export function passwordError(password: string, charset: CharsetMode): string | null {
  if (!password) return "Enter a secret to search for.";
  if (charset === "PIN" && !/^[0-9]+$/.test(password)) return "Use digits 0-9 only.";
  if (charset === "ALPHANUM_LOWER" && !/^[a-z0-5]+$/i.test(password)) {
    return "Use letters a-z and digits 0-5 only.";
  }
  if (charset === "FULL_ASCII_EXTRAPOLATED" && !/^[\x00-\x7f]+$/.test(password)) {
    return "Use plain ASCII characters only.";
  }
  return null;
}

/** floor(pi/4 * sqrt(N)), as in the backend encoder. */
export function optimalIterations(numQubits: number): number {
  return Math.max(1, Math.floor((Math.PI / 4) * Math.sqrt(2 ** numQubits)));
}

/** Rotation angle in radians after k iterations on an ideal register. */
export function idealAngle(iteration: number, numQubits: number): number {
  return (2 * iteration + 1) * Math.asin(1 / Math.sqrt(2 ** numQubits));
}

const ALPHANUM = "abcdefghijklmnopqrstuvwxyz012345";

/** Decode a basis state the way the backend does. */
export function decodeBits(bits: string, charset: CharsetMode): string {
  const width = ENCODING[charset].bits;
  let out = "";
  for (let i = 0; i + width <= bits.length; i += width) {
    const val = parseInt(bits.slice(i, i + width), 2);
    if (charset === "PIN") out += val <= 9 ? String(val) : "?";
    else if (charset === "ALPHANUM_LOWER") out += ALPHANUM[val];
    else out += val >= 32 && val <= 126 ? String.fromCharCode(val) : ".";
  }
  return out;
}

export function decodeKey(key: number, numQubits: number, charset: CharsetMode): string {
  return decodeBits(key.toString(2).padStart(numQubits, "0"), charset);
}

/** The part of the secret that was simulated, as the referee knows it. */
export function secretOf(frame: CrackFrame, charset: CharsetMode): string {
  return decodeBits(frame.target_bitstring, charset);
}
