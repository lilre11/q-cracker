"""Tests for noise profiles, the error-rate scale, and the heavy-hex map.

Each of these covers a defect the earlier build shipped: a fabricated per-step
noise model, a coupling map that was not heavy-hex, and no way to vary the
error rate.
"""

from __future__ import annotations

from collections import Counter, deque

import pytest

from app.quantum import noise_models
from app.quantum.noise_models import (
    MAX_NOISY_QUBITS,
    NoiseProfile,
    build_heavy_hex_27_coupling_map,
    build_noise_model,
    noise_supported,
    select_simulation_method,
)


def _undirected_edges():
    return {tuple(sorted(e)) for e in build_heavy_hex_27_coupling_map().get_edges()}


def test_coupling_map_is_actually_heavy_hex():
    edges = _undirected_edges()
    degree: Counter[int] = Counter()
    for u, v in edges:
        degree[u] += 1
        degree[v] += 1

    assert len(degree) == 27, "a 27-qubit device must use all 27 qubits"
    assert len(edges) == 28
    # The defining property: heavy-hex has no qubit with more than 3 neighbours.
    assert max(degree.values()) <= 3, f"degree-4 qubits are not heavy-hex: {degree}"


def test_coupling_map_is_connected():
    edges = _undirected_edges()
    neighbours: dict[int, list[int]] = {}
    for u, v in edges:
        neighbours.setdefault(u, []).append(v)
        neighbours.setdefault(v, []).append(u)

    seen, queue = {0}, deque([0])
    while queue:
        for nxt in neighbours.get(queue.popleft(), []):
            if nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    assert len(seen) == 27, "an unroutable, disconnected device is not a real topology"


def test_fabricated_per_step_noise_model_is_gone():
    """The old build invented an 'effective' error from n//4 gate layers."""
    assert not hasattr(noise_models, "build_step_noise_model")


def test_ideal_and_zero_scale_are_noiseless():
    assert build_noise_model(NoiseProfile.IDEAL) is None
    assert build_noise_model(NoiseProfile.NISQ_SUPERCONDUCTING, 0.0) is None


def test_every_noisy_profile_builds_a_model():
    for profile in NoiseProfile:
        if profile is NoiseProfile.IDEAL:
            continue
        assert build_noise_model(profile, 1.0) is not None


def test_simulation_method_has_no_monte_carlo_branch():
    for n in (2, 8, 10, 12, 16):
        method, shots = select_simulation_method(n, NoiseProfile.IDEAL)
        assert (method, shots) == ("statevector", 1)
    for profile in (NoiseProfile.TRAPPED_ION, NoiseProfile.HIGH_NOISE_STRESS):
        for n in (4, 8, 12):
            method, shots = select_simulation_method(n, profile)
            assert method == "density_matrix"
            assert shots == 1


def test_noisy_simulation_is_refused_above_the_memory_limit():
    ok, reason = noise_supported(MAX_NOISY_QUBITS + 2, NoiseProfile.NISQ_SUPERCONDUCTING)
    assert ok is False
    assert str(MAX_NOISY_QUBITS) in reason

    assert noise_supported(MAX_NOISY_QUBITS, NoiseProfile.NISQ_SUPERCONDUCTING)[0] is True
    assert noise_supported(16, NoiseProfile.IDEAL)[0] is True


def test_negative_error_scale_is_rejected():
    with pytest.raises(ValueError):
        build_noise_model(NoiseProfile.NISQ_SUPERCONDUCTING, -1.0)
