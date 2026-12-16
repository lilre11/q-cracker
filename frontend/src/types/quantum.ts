export type CharsetMode = "PIN" | "ALPHANUM_LOWER" | "FULL_ASCII_EXTRAPOLATED";

export type NoiseProfile =
  | "IDEAL"
  | "TRAPPED_ION"
  | "NISQ_SUPERCONDUCTING"
  | "HIGH_NOISE_STRESS";

export type GameMode = "RACE" | "OVER_ROTATION" | "NOISE_THRESHOLD";

export interface HealthResponse {
  status: string;
  aer_version: string;
  cpu_threads: number;
  cipher_rounds: number;
  max_noisy_qubits: number;
}

export interface CrackRequest {
  password: string;
  charset: CharsetMode;
  noise_profile: NoiseProfile;
  /** 0.0 = noiseless, 1.0 = the profile's published error rates (max 2.0). */
  error_scale: number;
  max_iterations?: number;
  playback_delay_ms: number;
  over_rotate: boolean;
  classical_seed?: number;
}

export interface MeasureRequest {
  action: "measure";
  password: string;
  charset: CharsetMode;
  iteration: number;
  noise_profile: NoiseProfile;
  error_scale: number;
  shots: number;
}

export interface BasisStateProb {
  bitstring: string;
  decoded: string;
  probability: number;
}

/** Classical attacker progress, counted in hash queries. */
export interface ClassicalProgress {
  queries_used: number;
  current_key: number;
  current_digest: number;
  found: boolean;
  found_at_query: number | null;
  total_keys: number;
  percent_searched: number;
  /** Average queries to find the key: N/2. */
  expected_queries: number;
  /** Measured throughput of the toy permutation on this machine. */
  keys_per_second: number;
  /** Real SHA-256 on classical hardware; unrelated to the toy permutation. */
  estimated_sha256_seconds: number;
}

export interface CircuitMetrics {
  num_qubits: number;
  transpiled_depth: number;
  /** Depth of the untranspiled circuit for one Grover iteration. */
  raw_depth: number;
  /** Gate name -> count for one Grover iteration, before transpilation. */
  raw_gate_counts: Record<string, number>;
  /** Gate name -> count after transpiling to rz, sx, x, cx. */
  transpiled_gate_counts: Record<string, number>;
  /** OpenQASM 3 source of one Grover iteration (oracle + diffusion). */
  circuit_qasm: string;
  two_qubit_gate_count: number;
  estimated_physical_qubits_surface_code: number;
  simulation_wall_time_ms: number;
  simulation_method: string;
  // Published estimate for a real SHA-256 attack (quoted, not simulated).
  sha256_logical_qubits_log2: number;
  sha256_attack_depth_log2_cycles: number;
  sha256_queries_log2: number;
  sha256_citation: string;
  is_extrapolated: boolean;
  full_num_qubits: number;
  extrapolated_log10_optimal_iterations: number;
  extrapolated_log10_circuit_depth: number;
  extrapolated_log10_wall_seconds: number;
}

export interface CrackFrame {
  iteration: number;
  optimal_iteration: number;
  /** What the engine was given. It never receives the password. */
  digest: number;
  digest_bitstring: string;
  num_qubits: number;
  /** Referee-side scoring only; not an input to the oracle. */
  target_bitstring: string;
  /** Referee-side scoring only; not an input to the oracle. */
  target_probability: number;
  /** Grover oracle queries used so far. */
  quantum_queries: number;
  top_states: BasisStateProb[];
  classical_progress: ClassicalProgress;
  simulation_method: string;
  is_final: boolean;
  circuit_metrics?: CircuitMetrics | null;
}

export interface ErrorFrame {
  error: string;
  is_final: true;
}

export interface MeasureResponse {
  type: "measurement";
  iteration: number;
  optimal_iteration: number;
  shots: number;
  outcomes: string[];
  sampled_bitstring: string;
  sampled_decoded: string;
  target_bitstring: string;
  success: boolean;
  success_rate: number;
  /** Measured bitstring -> shot count (top 32). */
  counts: Record<string, number>;
  over_rotated: boolean;
  noise_profile: NoiseProfile;
  error_scale: number;
}
