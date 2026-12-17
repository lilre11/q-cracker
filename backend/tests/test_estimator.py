"""Tests for transpiled metrics, extrapolation, and the quoted SHA-256 costs."""

from __future__ import annotations

import pytest

from app.quantum.cipher import permute
from app.quantum.encoder import CharsetMode, encode_password
from app.quantum.estimator import (
    SHA256_CITATION,
    estimate_circuit_metrics,
    log10_optimal_iterations,
)
from app.quantum.grover_engine import run_grover_simulation
from app.quantum.noise_models import NoiseProfile


def _metrics_for(password: str, charset: CharsetMode):
    encoded = encode_password(password, charset)
    digest = permute(int(encoded.target_bitstring, 2), encoded.num_qubits)
    run = run_grover_simulation(digest, encoded.num_qubits, 1, NoiseProfile.IDEAL)
    return encoded, estimate_circuit_metrics(run.single_step_circuit, encoded, 1.0, 1)


def test_transpiled_metrics_are_measured_not_guessed():
    encoded, metrics = _metrics_for("42", CharsetMode.PIN)
    assert metrics.num_qubits == encoded.num_qubits == 8
    assert metrics.transpiled_depth > 0
    assert metrics.two_qubit_gate_count > 0
    assert metrics.estimated_physical_qubits_surface_code == 8 * 1250


def test_extrapolation_keeps_growing_with_password_length():
    """The old build capped at 64 bits, so 8, 9 and 12 chars looked identical."""
    values = []
    for length in (8, 9, 12, 20):
        _, metrics = _metrics_for("a" * length, CharsetMode.FULL_ASCII_EXTRAPOLATED)
        values.append(metrics.extrapolated_log10_optimal_iterations)

    assert values == sorted(values)
    assert len(set(values)) == len(values), "longer passwords must cost strictly more"


def test_extrapolated_values_are_finite_logs():
    _, metrics = _metrics_for("a" * 40, CharsetMode.FULL_ASCII_EXTRAPOLATED)
    assert metrics.full_num_qubits == 320
    for value in (
        metrics.extrapolated_log10_optimal_iterations,
        metrics.extrapolated_log10_circuit_depth,
        metrics.extrapolated_log10_wall_seconds,
    ):
        assert value == value and abs(value) < 1e6  # finite, not inf/nan


def test_wall_time_extrapolation_does_not_depend_on_the_iteration_limit():
    """A run cut to one iteration used to look 200 times cheaper than a full one."""
    encoded = encode_password("Secr3t!", CharsetMode.FULL_ASCII_EXTRAPOLATED)
    step = run_grover_simulation(0, encoded.num_qubits, 0).single_step_circuit

    def log10_wall(wall_ms: float, iterations: int) -> float:
        metrics = estimate_circuit_metrics(step, encoded, wall_ms, iterations)
        return metrics.extrapolated_log10_wall_seconds

    per_iteration_ms = 80.0
    full = log10_wall(201 * per_iteration_ms, 201)
    assert log10_wall(per_iteration_ms, 1) == pytest.approx(full, abs=1e-3)
    assert log10_wall(400 * per_iteration_ms, 400) == pytest.approx(full, abs=1e-3)
    # 0.08 s/iteration * 2^(56-16) * (pi/4) * 2^(56/2), worked out by hand.
    assert full == pytest.approx(19.268, abs=1e-2)
    # Nothing simulated: still a finite number, not a division by zero.
    assert abs(log10_wall(0.0, 0)) < 1e6


def test_log10_optimal_iterations_matches_the_closed_form():
    # (pi/4) * sqrt(2^12) = 50.27 -> log10 ~= 1.7013
    assert abs(log10_optimal_iterations(12) - 1.7013) < 1e-3


def test_sha256_costs_are_quoted_with_a_source():
    _, metrics = _metrics_for("42", CharsetMode.PIN)
    # Published figures, not anything this project simulates.
    assert 12.0 < metrics.sha256_logical_qubits_log2 < 13.0
    assert 150.0 < metrics.sha256_attack_depth_log2_cycles < 160.0
    assert metrics.sha256_queries_log2 == 128.0
    assert "arXiv" in SHA256_CITATION and metrics.sha256_citation == SHA256_CITATION
