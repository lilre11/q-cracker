"""Pydantic v2 request, response, and WebSocket frame schemas.

Note on roles. The *attacker* (the Grover engine) is given only a digest and
must find its preimage by search. The *referee* (the API layer) knows the
secret, and uses it solely to score the attack for the UI: the `target_*`
fields below are referee-side scoring, never inputs to the oracle.
"""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field

from app.quantum.encoder import CharsetMode
from app.quantum.noise_models import NoiseProfile


class HealthResponse(BaseModel):
    status: str = "ok"
    aer_version: str
    cpu_threads: int
    cipher_rounds: int
    max_noisy_qubits: int


class CrackRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=64)
    charset: CharsetMode = CharsetMode.PIN
    noise_profile: NoiseProfile = NoiseProfile.IDEAL
    # 0.0 = noiseless, 1.0 = the profile's published error rates.
    error_scale: float = Field(default=1.0, ge=0.0, le=2.0)
    max_iterations: Optional[int] = Field(default=None, ge=1, le=400)
    playback_delay_ms: int = Field(default=80, ge=0, le=2000)
    over_rotate: bool = False
    classical_seed: Optional[int] = Field(default=None, ge=0)


class MeasureRequest(BaseModel):
    """Collapse the register at a chosen iteration with a real measurement."""

    action: str = "measure"
    password: str = Field(..., min_length=1, max_length=64)
    charset: CharsetMode = CharsetMode.PIN
    iteration: int = Field(..., ge=0, le=400)
    noise_profile: NoiseProfile = NoiseProfile.IDEAL
    error_scale: float = Field(default=1.0, ge=0.0, le=2.0)
    shots: int = Field(default=1, ge=1, le=4096)


class BasisStateSchema(BaseModel):
    bitstring: str
    decoded: str
    probability: float


class ClassicalProgressSchema(BaseModel):
    """Real progress of the classical attacker, counted in hash queries."""

    queries_used: int
    current_key: int
    current_digest: int
    found: bool
    found_at_query: Optional[int] = None
    total_keys: int
    percent_searched: float
    expected_queries: float
    keys_per_second: float
    # Real SHA-256 on classical hardware; unrelated to the toy permutation.
    estimated_sha256_seconds: float = 0.0


class CircuitMetricsSchema(BaseModel):
    num_qubits: int
    transpiled_depth: int
    two_qubit_gate_count: int
    estimated_physical_qubits_surface_code: int
    simulation_wall_time_ms: float
    simulation_method: str = "statevector"

    # The simulated circuit itself, for display rather than a schematic.
    raw_depth: int = 0
    raw_gate_counts: dict[str, int] = Field(default_factory=dict)
    transpiled_gate_counts: dict[str, int] = Field(default_factory=dict)
    circuit_qasm: str = ""

    # Quoted from the literature, not computed here.
    sha256_logical_qubits_log2: float
    sha256_attack_depth_log2_cycles: float
    sha256_queries_log2: float
    sha256_citation: str

    is_extrapolated: bool = False
    full_num_qubits: int = 0
    extrapolated_log10_optimal_iterations: float = 0.0
    extrapolated_log10_circuit_depth: float = 0.0
    extrapolated_log10_wall_seconds: float = 0.0


class CrackFrame(BaseModel):
    iteration: int
    optimal_iteration: int
    # What the attacker was given.
    digest: int
    digest_bitstring: str
    num_qubits: int
    # Referee-side scoring only (see module docstring).
    target_bitstring: str
    target_probability: float
    quantum_queries: int
    top_states: list[BasisStateSchema]
    classical_progress: ClassicalProgressSchema
    simulation_method: str = "statevector"
    is_final: bool = False
    circuit_metrics: Optional[CircuitMetricsSchema] = None


class MeasureResponse(BaseModel):
    type: str = "measurement"
    iteration: int
    optimal_iteration: int
    shots: int
    outcomes: list[str]
    # Tally over every shot, so the UI can draw the measured distribution.
    counts: dict[str, int] = Field(default_factory=dict)
    sampled_bitstring: str
    sampled_decoded: str
    target_bitstring: str
    success: bool
    success_rate: float
    over_rotated: bool
    noise_profile: NoiseProfile
    error_scale: float


class ErrorFrame(BaseModel):
    error: str
    is_final: bool = True
