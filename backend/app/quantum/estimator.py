"""Transpiler metrics, surface-code estimates, and published SHA-256 attack costs.

Two very different numbers live in this module, and the distinction matters:

1. Measured metrics for the *toy* permutation oracle this project actually
   simulates. These come from really transpiling the circuit.
2. Published cost estimates for a *real* SHA-256 pre-image attack. These are
   quoted from the literature, not computed here, because the circuit is far
   beyond anything that can be simulated (see SHA256_* constants).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from qiskit import QuantumCircuit, qasm3, transpile

from app.quantum.encoder import EncodedPassword
from app.quantum.noise_models import HARDWARE_BASIS_GATES, build_heavy_hex_27_coupling_map

_HEAVY_HEX_27 = build_heavy_hex_27_coupling_map()

# Surface-code distance d=25 (~1250 physical qubits per logical qubit)
_SURFACE_CODE_DISTANCE = 25
_PHYSICAL_PER_LOGICAL = 2 * (_SURFACE_CODE_DISTANCE**2)

# Published cost of a Grover pre-image attack on SHA-256, quoted as log2 values.
#
#   Amy, Di Matteo, Gheorghiu, Mosca, Parent, Schanck,
#   "Estimating the cost of generic quantum pre-image attacks on SHA-2 and SHA-3",
#   SAC 2016. arXiv:1603.09383
#
# The paper exhibits a SHA-256 pre-image circuit approximately 2^153.8 surface
# code cycles deep, requiring approximately 2^12.6 logical qubits, for a total
# cost of 2^166.4 logical-qubit-cycles, and about 2^128 oracle queries.
#
# These are quoted, NOT derived from the simulation below. A real SHA-256 oracle
# needs thousands of logical qubits; simulating it classically would require
# 2^6200 amplitudes, so it is permanently out of reach of this project.
SHA256_LOGICAL_QUBITS_LOG2 = 12.6
SHA256_ATTACK_DEPTH_LOG2_CYCLES = 153.8
SHA256_ATTACK_COST_LOG2_QUBIT_CYCLES = 166.4
SHA256_QUERIES_LOG2 = 128.0
SHA256_CITATION = "Amy et al., SAC 2016 (arXiv:1603.09383)"

_LOG10_2 = math.log10(2.0)
_LOG10_PI_OVER_4 = math.log10(math.pi / 4.0)


@dataclass(frozen=True)
class TranspiledCircuitMetrics:
    """Measured metrics for the simulated oracle, plus quoted SHA-256 costs.

    Extrapolated quantities are carried as base-10 logarithms. A full-length
    password has a search space far beyond any integer worth materialising, so
    the UI renders these as powers of ten.
    """

    num_qubits: int
    transpiled_depth: int
    two_qubit_gate_count: int
    estimated_physical_qubits_surface_code: int
    simulation_wall_time_ms: float

    # The circuit actually simulated, so the UI can show it rather than a sketch.
    raw_depth: int = 0
    raw_gate_counts: dict[str, int] = field(default_factory=dict)
    transpiled_gate_counts: dict[str, int] = field(default_factory=dict)
    circuit_qasm: str = ""

    # Quoted literature values for a real SHA-256 attack (see constants above).
    sha256_logical_qubits_log2: float = SHA256_LOGICAL_QUBITS_LOG2
    sha256_attack_depth_log2_cycles: float = SHA256_ATTACK_DEPTH_LOG2_CYCLES
    sha256_queries_log2: float = SHA256_QUERIES_LOG2
    sha256_citation: str = SHA256_CITATION

    # Extrapolation to the untruncated password, in log10 units.
    is_extrapolated: bool = False
    full_num_qubits: int = 0
    extrapolated_log10_optimal_iterations: float = 0.0
    extrapolated_log10_circuit_depth: float = 0.0
    extrapolated_log10_wall_seconds: float = 0.0


def log10_optimal_iterations(num_qubits: int) -> float:
    """log10 of Grover's optimal iteration count, (pi/4) * sqrt(2^n).

    Computed in log space so that passwords of any length stay representable.
    """
    return _LOG10_PI_OVER_4 + (num_qubits / 2.0) * _LOG10_2


def estimate_circuit_metrics(
    single_step_circuit: QuantumCircuit,
    encoded: EncodedPassword,
    simulation_wall_time_ms: float,
    simulated_iterations: int,
) -> TranspiledCircuitMetrics:
    """Transpile one Grover iteration onto 27-qubit heavy-hex and estimate resources.

    ``simulated_iterations`` is how many iterations ``simulation_wall_time_ms`` covers,
    which is not always k_opt: a run can be cut short or over-rotated.
    """
    transpiled = transpile(
        single_step_circuit,
        coupling_map=_HEAVY_HEX_27,
        basis_gates=HARDWARE_BASIS_GATES,
        optimization_level=1,
        seed_transpiler=42,
    )

    ops = transpiled.count_ops()
    cx_count = int(ops.get("cx", 0))
    depth = int(transpiled.depth())
    physical_qubits = encoded.num_qubits * _PHYSICAL_PER_LOGICAL

    # Export the circuit that was simulated. The QASM expands multi-controlled
    # gates into their definitions, so it shows the real gate sequence.
    try:
        circuit_qasm = qasm3.dumps(single_step_circuit)
    except Exception:  # pragma: no cover - exporter is best-effort
        circuit_qasm = ""

    full_n = encoded.full_num_qubits or encoded.num_qubits
    log10_iters = log10_optimal_iterations(full_n)

    # One step's depth grows roughly linearly with register width; the whole
    # attack is that step repeated k_opt times.
    width_ratio = full_n / max(1, encoded.num_qubits)
    log10_depth = math.log10(max(1, depth) * max(1.0, width_ratio)) + log10_iters

    # Classical statevector simulation costs O(2^n) per gate, so one iteration of the
    # full-length attack costs 2^(full_n - n) measured iterations, repeated k_opt times.
    measured_seconds = max(simulation_wall_time_ms, 1e-6) / 1000.0
    log10_wall = (
        math.log10(measured_seconds / max(1, simulated_iterations))
        + (full_n - encoded.num_qubits) * _LOG10_2
        + log10_iters
    )

    return TranspiledCircuitMetrics(
        num_qubits=encoded.num_qubits,
        transpiled_depth=depth,
        two_qubit_gate_count=cx_count,
        estimated_physical_qubits_surface_code=physical_qubits,
        simulation_wall_time_ms=round(simulation_wall_time_ms, 2),
        raw_depth=int(single_step_circuit.depth()),
        raw_gate_counts={k: int(v) for k, v in single_step_circuit.count_ops().items()},
        transpiled_gate_counts={k: int(v) for k, v in ops.items()},
        circuit_qasm=circuit_qasm,
        is_extrapolated=encoded.is_extrapolated,
        full_num_qubits=full_n,
        extrapolated_log10_optimal_iterations=round(log10_iters, 3),
        extrapolated_log10_circuit_depth=round(log10_depth, 3),
        extrapolated_log10_wall_seconds=round(log10_wall, 3),
    )
