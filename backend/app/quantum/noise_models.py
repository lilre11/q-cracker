"""Hardware noise models, decoherence profiles, and 27-qubit heavy-hex coupling map."""

from __future__ import annotations

import math
from enum import Enum
from typing import Optional

from qiskit.transpiler import CouplingMap
from qiskit_aer.noise import (
    NoiseModel,
    ReadoutError,
    depolarizing_error,
    thermal_relaxation_error,
)


class NoiseProfile(str, Enum):
    """Supported quantum hardware noise & decoherence profiles."""

    IDEAL = "IDEAL"
    TRAPPED_ION = "TRAPPED_ION"
    NISQ_SUPERCONDUCTING = "NISQ_SUPERCONDUCTING"
    HIGH_NOISE_STRESS = "HIGH_NOISE_STRESS"


# Basis gates used when transpiling noisy circuits and estimating hardware depth
HARDWARE_BASIS_GATES = ["rz", "sx", "x", "cx"]

# Noisy simulation uses exact density_matrix, which costs O(4^n). Measured on the real
# transpiled oracle: ~5 s at 8 qubits, ~154 s at 10 qubits. Larger noisy runs are refused.
MAX_NOISY_QUBITS = 8

# Per-profile physical constants (unchanged):
# (p_1q, p_2q, T1, T2, time_1q, time_2q, readout [[P(0|0), P(1|0)], [P(0|1), P(1|1)]] or None)
_PROFILE_PARAMS = {
    # 0.05% 1Q gate error, 0.3% 2Q gate error, long T1=10s, T2=1s
    NoiseProfile.TRAPPED_ION: (0.0005, 0.003, 10.0, 1.0, 10e-6, 100e-6, None),
    # 0.1% 1Q, 1.2% 2Q CX, T1=100us, T2=80us, ~2% asymmetric readout error
    NoiseProfile.NISQ_SUPERCONDUCTING: (
        0.001, 0.012, 100e-6, 80e-6, 35e-9, 300e-9,
        [[0.985, 0.015], [0.025, 0.975]],
    ),
    # 0.5% 1Q, 3.0% 2Q depolarizing + fast decoherence
    NoiseProfile.HIGH_NOISE_STRESS: (
        0.005, 0.030, 40e-6, 30e-6, 50e-9, 400e-9,
        [[0.96, 0.04], [0.05, 0.95]],
    ),
}


def _scaled_depol_prob(p: float, num_qubits: int, error_scale: float) -> float:
    """Scale a depolarizing probability and clamp it to the valid range [0, 4^n/(4^n-1)]."""
    p_max = (4**num_qubits) / (4**num_qubits - 1)
    return min(max(p * error_scale, 0.0), p_max)


def _scaled_readout(matrix: list[list[float]], error_scale: float) -> ReadoutError:
    """Scale the off-diagonal readout flip probabilities, keeping each row a distribution."""
    p01 = min(max(matrix[0][1] * error_scale, 0.0), 1.0)
    p10 = min(max(matrix[1][0] * error_scale, 0.0), 1.0)
    return ReadoutError([[1.0 - p01, p01], [p10, 1.0 - p10]])


def build_noise_model(
    profile: NoiseProfile | str, error_scale: float = 1.0
) -> Optional[NoiseModel]:
    """Build a Qiskit Aer NoiseModel for the requested hardware profile.

    error_scale multiplies every depolarizing probability and readout flip probability
    and every gate time (thermal relaxation exposure): 0.0 = noiseless, 1.0 = the
    profile's stated rates, >1.0 = worse than stated. Scaled probabilities are clamped
    to their valid ranges.

    Returns None for IDEAL or error_scale == 0.0 so AerSimulator runs noiseless.
    """
    prof = NoiseProfile(profile)
    if not math.isfinite(error_scale) or error_scale < 0.0:
        raise ValueError(f"error_scale must be a finite number >= 0, got {error_scale}")
    if prof == NoiseProfile.IDEAL or error_scale == 0.0:
        return None
    if prof not in _PROFILE_PARAMS:
        raise ValueError(f"Unsupported noise profile: {profile}")

    p1q, p2q, t1, t2, time_1q, time_2q, readout_matrix = _PROFILE_PARAMS[prof]
    time_1q *= error_scale
    time_2q *= error_scale

    depol_1q = depolarizing_error(_scaled_depol_prob(p1q, 1, error_scale), 1)
    therm_1q = thermal_relaxation_error(t1, t2, time_1q)
    err_1q = depol_1q.compose(therm_1q)

    depol_2q = depolarizing_error(_scaled_depol_prob(p2q, 2, error_scale), 2)
    therm_2q = thermal_relaxation_error(t1, t2, time_2q).tensor(
        thermal_relaxation_error(t1, t2, time_2q)
    )
    err_2q = depol_2q.compose(therm_2q)

    noise_model = NoiseModel()
    noise_model.add_all_qubit_quantum_error(err_1q, ["sx", "x", "h"])
    noise_model.add_all_qubit_quantum_error(err_2q, ["cx"])
    if readout_matrix is not None:
        noise_model.add_all_qubit_readout_error(_scaled_readout(readout_matrix, error_scale))
    return noise_model


def select_simulation_method(num_qubits: int, profile: NoiseProfile | str) -> tuple[str, int]:
    """Select AerSimulator method and trajectory count.

    - IDEAL: statevector (1 pass)
    - Noisy: exact density_matrix (1 pass); use noise_supported() to bound num_qubits.
    """
    prof = NoiseProfile(profile)
    if prof == NoiseProfile.IDEAL:
        return ("statevector", 1)
    return ("density_matrix", 1)


def noise_supported(num_qubits: int, profile: NoiseProfile | str) -> tuple[bool, str]:
    """Return (True, "") if the profile can be simulated at num_qubits, else (False, reason)."""
    prof = NoiseProfile(profile)
    if prof == NoiseProfile.IDEAL or num_qubits <= MAX_NOISY_QUBITS:
        return (True, "")
    return (
        False,
        f"Noisy simulation is limited to {MAX_NOISY_QUBITS} qubits (MAX_NOISY_QUBITS) "
        f"because the exact density-matrix simulation scales as O(4^n); "
        f"got {num_qubits} qubits. Use the IDEAL profile or fewer qubits.",
    )


def build_heavy_hex_27_coupling_map() -> CouplingMap:
    """Return a 27-qubit IBM Falcon heavy-hex coupling map (bidirectional)."""
    undirected_edges = [
        (0, 1), (1, 2), (1, 4), (2, 3), (3, 5), (4, 7), (5, 8), (6, 7), (7, 10),
        (8, 9), (8, 11), (10, 12), (11, 14), (12, 13), (12, 15), (13, 14), (14, 16),
        (15, 18), (16, 19), (17, 18), (18, 21), (19, 20), (19, 22), (21, 23),
        (22, 25), (23, 24), (24, 25), (25, 26),
    ]
    directed: list[list[int]] = []
    for u, v in undirected_edges:
        directed.append([u, v])
        directed.append([v, u])
    return CouplingMap(directed)
