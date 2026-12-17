"""Grover preimage search over the toy permutation in :mod:`app.quantum.cipher`.

The engine is given a digest and nothing else.  Its oracle applies the permutation P,
phase-flips the single basis state equal to the digest, then applies P^-1, which marks
exactly the x with ``P(x) == digest`` without the simulator ever being told what x is.
Amplitude amplification then has to find it.

Per-iteration snapshots use ``save_probabilities`` (2^n floats) instead of full state
copies, and long runs are executed in chunks whose final state is carried into the next
``run()`` call, so frames can be streamed out while the simulation is still going.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass

import numpy as np
from qiskit import QuantumCircuit, transpile
from qiskit_aer import AerSimulator

from app.quantum.cipher import permute_circuit
from app.quantum.noise_models import (
    HARDWARE_BASIS_GATES,
    NoiseProfile,
    build_noise_model,
    noise_supported,
    select_simulation_method,
)


class SimulationCancelled(Exception):
    """Raised when a caller's cancel event stops a simulation before it finishes."""


@dataclass(frozen=True)
class BasisStateProb:
    """Probability of a single computational basis state.

    The engine deals in bitstrings only; turning one back into text is the caller's job.
    """

    bitstring: str
    probability: float


@dataclass(frozen=True)
class GroverIterationResult:
    """Probability snapshot after Grover iteration ``iteration``."""

    iteration: int
    target_probability: float
    top_states: list[BasisStateProb]


@dataclass(frozen=True)
class GroverRunResult:
    """Full simulation output for iterations ``0..max_iterations``."""

    digest: int
    num_qubits: int
    simulation_method: str
    iterations: list[GroverIterationResult]
    simulation_wall_time_ms: float
    single_step_circuit: QuantumCircuit
    oracle_queries: int


def build_oracle(digest: int, num_qubits: int) -> QuantumCircuit:
    """Build the preimage oracle for ``digest``: P, phase-flip |digest>, then P^-1.

    The marked states are exactly those x with ``permute(x, num_qubits) == digest``.  The
    oracle is constructed from the digest alone, so building it reveals no preimage.
    """
    if not 0 <= digest < (1 << num_qubits):
        raise ValueError(f"digest={digest} is not a {num_qubits}-bit value")

    qc = QuantumCircuit(num_qubits, name="PreimageOracle")
    qc.compose(permute_circuit(num_qubits), inplace=True)

    # Qiskit is little-endian: qubit i holds bit i of the digest.
    zero_qubits = [i for i in range(num_qubits) if not (digest >> i) & 1]
    for q in zero_qubits:
        qc.x(q)
    _multi_controlled_z(qc, num_qubits)
    for q in zero_qubits:
        qc.x(q)

    qc.compose(permute_circuit(num_qubits, inverse=True), inplace=True)
    return qc


def build_diffusion(num_qubits: int) -> QuantumCircuit:
    """Build the Grover diffusion operator H^n X^n MCZ X^n H^n."""
    qc = QuantumCircuit(num_qubits, name="Diffusion")
    qubits = list(range(num_qubits))
    qc.h(qubits)
    qc.x(qubits)
    _multi_controlled_z(qc, num_qubits)
    qc.x(qubits)
    qc.h(qubits)
    return qc


def build_single_grover_step(digest: int, num_qubits: int) -> QuantumCircuit:
    """Build one Grover iteration: preimage oracle followed by diffusion."""
    step = QuantumCircuit(num_qubits, name="GroverStep")
    step.compose(build_oracle(digest, num_qubits), inplace=True)
    step.compose(build_diffusion(num_qubits), inplace=True)
    return step


def run_grover_simulation(
    digest: int,
    num_qubits: int,
    max_iterations: int,
    noise_profile: NoiseProfile | str = NoiseProfile.IDEAL,
    error_scale: float = 1.0,
    top_k: int = 8,
    chunk_size: int = 10,
    on_chunk: Callable[[list[GroverIterationResult]], None] | None = None,
    score_index: int | None = None,
    cancel: threading.Event | None = None,
) -> GroverRunResult:
    """Run Grover preimage search for ``digest`` and snapshot every iteration.

    ``score_index`` is referee bookkeeping only: when given, each frame also reports the
    probability of that basis state so a caller can plot it.  It never reaches the oracle
    or the search.  When it is ``None`` the frame reports the top state's probability.

    ``on_chunk`` is invoked after each simulated chunk with that chunk's new frames, so a
    caller can stream results while the run continues.

    Setting ``cancel`` from another thread makes the run raise
    :class:`SimulationCancelled` before its next chunk.
    """
    max_iters = max(0, max_iterations)
    method, step_for_sim, noise_model = _prepare_step(
        digest, num_qubits, noise_profile, error_scale
    )

    frames: list[GroverIterationResult] = []
    queries = 0
    start = time.perf_counter()
    for chunk in _probability_chunks(
        num_qubits=num_qubits,
        max_iterations=max_iters,
        method=method,
        step_for_sim=step_for_sim,
        noise_model=noise_model,
        chunk_size=chunk_size,
        cancel=cancel,
    ):
        new_frames = [
            _build_frame(iteration, probs, num_qubits, top_k, score_index)
            for iteration, probs in chunk
        ]
        queries += sum(1 for iteration, _ in chunk if iteration > 0)
        frames.extend(new_frames)
        if on_chunk is not None:
            on_chunk(new_frames)
    wall_ms = (time.perf_counter() - start) * 1000.0

    return GroverRunResult(
        digest=digest,
        num_qubits=num_qubits,
        simulation_method=method,
        iterations=frames,
        simulation_wall_time_ms=round(wall_ms, 2),
        single_step_circuit=build_single_grover_step(digest, num_qubits),
        oracle_queries=queries,
    )


def measure_at(
    digest: int,
    num_qubits: int,
    iteration: int,
    noise_profile: NoiseProfile | str = NoiseProfile.IDEAL,
    error_scale: float = 1.0,
    shots: int = 1,
    cancel: threading.Event | None = None,
    chunk_size: int = 10,
) -> list[str]:
    """Measure the register after ``iteration`` Grover steps and return the outcomes.

    One bitstring per shot, most significant qubit first, matching the basis-state
    ordering used by :class:`BasisStateProb`.  Readout error in the noise model shows up
    here and only here.

    The steps run in chunks, like :func:`run_grover_simulation`, so that ``cancel`` can
    stop a long measurement.  Only the last chunk is measured.
    """
    method, step_for_sim, noise_model = _prepare_step(
        digest, num_qubits, noise_profile, error_scale
    )

    sim = AerSimulator(method=method, noise_model=noise_model)
    state = None
    remaining = max(0, iteration)

    while True:
        _raise_if_cancelled(cancel)
        steps = min(max(1, chunk_size), remaining)
        qc = _seeded_circuit(num_qubits, method, state)
        for _ in range(steps):
            qc.compose(step_for_sim, inplace=True)
        remaining -= steps

        if remaining == 0:
            qc.measure_all()
            result = sim.run(qc, shots=max(1, shots), memory=True).result()
            return list(result.get_memory())

        _save_carry(qc, method)
        state = _renormalise_carry(sim.run(qc, shots=1).result().data(0)["carry"], method)


def _raise_if_cancelled(cancel: threading.Event | None) -> None:
    """Stop the calling simulation if its caller no longer wants the result."""
    if cancel is not None and cancel.is_set():
        raise SimulationCancelled


def _multi_controlled_z(qc: QuantumCircuit, num_qubits: int) -> None:
    """Append a phase flip on |1...1> to ``qc`` (H + MCX + H on the last qubit)."""
    if num_qubits == 1:
        qc.z(0)
        return
    qc.h(num_qubits - 1)
    qc.mcx(list(range(num_qubits - 1)), num_qubits - 1)
    qc.h(num_qubits - 1)


def _prepare_step(
    digest: int,
    num_qubits: int,
    noise_profile: NoiseProfile | str,
    error_scale: float,
) -> tuple[str, QuantumCircuit, object | None]:
    """Resolve simulation method, the step circuit to simulate, and the noise model."""
    profile = NoiseProfile(noise_profile)
    step = build_single_grover_step(digest, num_qubits)

    if profile == NoiseProfile.IDEAL:
        method, _ = select_simulation_method(num_qubits, profile)
        # Leave MCX intact: Aer has a fast native implementation for the ideal case.
        return method, step, None

    supported, reason = noise_supported(num_qubits, profile)
    if not supported:
        raise ValueError(reason)

    method, _ = select_simulation_method(num_qubits, profile)
    noise_model = build_noise_model(profile, error_scale)
    # Gate noise only attaches to gates the noise model knows about.
    step_for_sim = transpile(step, basis_gates=HARDWARE_BASIS_GATES, optimization_level=1)
    return method, step_for_sim, noise_model


def _seeded_circuit(num_qubits: int, method: str, state: np.ndarray | None) -> QuantumCircuit:
    """Start a chunk from the carried ``state``, or from the uniform superposition."""
    qc = QuantumCircuit(num_qubits)
    if state is None:
        qc.h(range(num_qubits))
    elif method == "density_matrix":
        qc.set_density_matrix(state)
    else:
        qc.set_statevector(state)
    return qc


def _save_carry(qc: QuantumCircuit, method: str) -> None:
    """Save the simulator state as ``carry``, to seed the next chunk."""
    if method == "density_matrix":
        qc.save_density_matrix(label="carry")
    else:
        qc.save_statevector(label="carry")


def _renormalise_carry(state: object, method: str) -> np.ndarray:
    """Restore exact normalisation of a state carried between chunks.

    Aer validates the state handed to ``set_density_matrix`` / ``set_statevector``
    strictly, and simulating noise channels lets the trace (or norm) drift by a
    few parts in 10^6 - enough to be rejected. The drift is pure floating-point
    error: a density matrix must have trace 1 and a statevector unit norm, so
    rescaling restores the intended state rather than altering the physics.
    """
    arr = np.asarray(state, dtype=complex)
    if method == "density_matrix":
        trace = np.trace(arr).real
        if trace <= 0:  # pragma: no cover - would mean the simulation diverged
            raise ValueError(f"carried density matrix has non-positive trace {trace}")
        # Symmetrise too, so tiny asymmetries cannot fail the Hermiticity check.
        arr = (arr + arr.conj().T) / 2.0
        return arr / np.trace(arr).real
    norm = float(np.linalg.norm(arr))
    if norm <= 0:  # pragma: no cover
        raise ValueError("carried statevector has zero norm")
    return arr / norm


def _probability_chunks(
    num_qubits: int,
    max_iterations: int,
    method: str,
    step_for_sim: QuantumCircuit,
    noise_model: object | None,
    chunk_size: int,
    cancel: threading.Event | None,
) -> Iterator[list[tuple[int, np.ndarray]]]:
    """Yield ``(iteration, probabilities)`` pairs, one list per simulated chunk.

    Each chunk saves the simulator state as its last instruction and the next chunk is
    seeded with it, which makes a long run resumable without changing its result.
    """
    size_limit = max(1, chunk_size)
    sim = AerSimulator(method=method, noise_model=noise_model)
    state = None
    done = 0

    while True:
        _raise_if_cancelled(cancel)
        steps = min(size_limit, max_iterations - done)
        qc = _seeded_circuit(num_qubits, method, state)

        labels: list[tuple[int, str]] = []
        if done == 0:
            qc.save_probabilities(label="p0")
            labels.append((0, "p0"))
        for j in range(1, steps + 1):
            qc.compose(step_for_sim, inplace=True)
            label = f"p{done + j}"
            qc.save_probabilities(label=label)
            labels.append((done + j, label))

        more_to_come = done + steps < max_iterations
        if more_to_come:
            _save_carry(qc, method)

        data = sim.run(qc, shots=1).result().data(0)
        yield [(k, np.asarray(data[label], dtype=np.float64)) for k, label in labels]

        done += steps
        if not more_to_come:
            return
        state = _renormalise_carry(data["carry"], method)


def _build_frame(
    iteration: int,
    probs: np.ndarray,
    num_qubits: int,
    top_k: int,
    score_index: int | None,
) -> GroverIterationResult:
    """Turn one probability array into an iteration frame with its top-K basis states."""
    k = min(max(1, top_k), probs.size)
    if k == probs.size:
        order = np.argsort(probs)[::-1]
    else:
        part = np.argpartition(probs, -k)[-k:]
        order = part[np.argsort(probs[part])[::-1]]

    top_states = [
        BasisStateProb(
            bitstring=format(int(idx), f"0{num_qubits}b"),
            probability=round(float(probs[idx]), 6),
        )
        for idx in order
    ]
    target = float(probs[score_index]) if score_index is not None else float(probs[order[0]])
    return GroverIterationResult(
        iteration=iteration,
        target_probability=round(target, 6),
        top_states=top_states,
    )
