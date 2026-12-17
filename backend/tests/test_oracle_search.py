"""The central tests: the attacker is given a digest and must search for it.

The whole point of the rewrite is that nothing here ever tells the quantum
engine the answer. Every test below passes a digest and checks that Grover
finds the preimage on its own.
"""

from __future__ import annotations

import inspect
from collections import Counter

import numpy as np
import pytest

from app.quantum.cipher import permute
from app.quantum.grover_engine import (
    SimulationCancelled,
    build_oracle,
    measure_at,
    run_grover_simulation,
)
from app.quantum.noise_models import NoiseProfile


def _k_opt(n: int) -> int:
    return int(np.floor((np.pi / 4.0) * np.sqrt(2**n)))


def test_oracle_is_built_from_the_digest_alone():
    """build_oracle must not accept the secret in any form."""
    params = list(inspect.signature(build_oracle).parameters)
    assert params == ["digest", "num_qubits"]


def test_grover_recovers_the_secret_given_only_its_digest():
    secret, n = 2067, 12
    digest = permute(secret, n)
    assert digest != secret  # otherwise the test proves nothing

    result = run_grover_simulation(
        digest=digest,
        num_qubits=n,
        max_iterations=_k_opt(n),
        noise_profile=NoiseProfile.IDEAL,
    )

    final = result.iterations[-1]
    top = final.top_states[0]
    assert int(top.bitstring, 2) == secret
    assert top.probability > 0.99
    assert result.oracle_queries == _k_opt(n)


def test_search_works_without_any_scoring_hint():
    """score_index is referee-only: omitting it must not change the search."""
    secret, n = 345, 10
    digest = permute(secret, n)

    blind = run_grover_simulation(digest, n, _k_opt(n), NoiseProfile.IDEAL)
    scored = run_grover_simulation(
        digest, n, _k_opt(n), NoiseProfile.IDEAL, score_index=secret
    )

    assert int(blind.iterations[-1].top_states[0].bitstring, 2) == secret
    assert scored.iterations[-1].target_probability > 0.99
    # The underlying distribution must be identical either way.
    assert blind.iterations[-1].top_states[0].probability == pytest.approx(
        scored.iterations[-1].top_states[0].probability, abs=1e-9
    )


@pytest.mark.parametrize("secret", [0, 1, 255, 170])
def test_recovery_does_not_depend_on_where_the_secret_sits(secret):
    """The old build faked this; position must not decide the outcome."""
    n = 8
    result = run_grover_simulation(permute(secret, n), n, _k_opt(n), NoiseProfile.IDEAL)
    assert int(result.iterations[-1].top_states[0].bitstring, 2) == secret


def test_amplification_starts_at_uniform_and_peaks_at_k_opt():
    secret, n = 99, 10
    k = _k_opt(n)
    result = run_grover_simulation(
        permute(secret, n), n, k, NoiseProfile.IDEAL, score_index=secret
    )

    assert len(result.iterations) == k + 1
    assert result.iterations[0].target_probability == pytest.approx(1 / 2**n, abs=1e-4)
    assert result.iterations[-1].target_probability > 0.99


def test_over_rotation_falls_back_past_the_optimum():
    secret, n = 42, 8
    k = _k_opt(n)
    result = run_grover_simulation(
        permute(secret, n), n, k + 6, NoiseProfile.IDEAL, score_index=secret
    )
    assert result.iterations[k].target_probability > 0.95
    assert result.iterations[k + 5].target_probability < result.iterations[k].target_probability


def test_chunked_streaming_matches_a_single_pass():
    """Streaming must not change the physics."""
    secret, n = 321, 10
    digest, k = permute(secret, n), _k_opt(n)

    streamed: list = []
    chunked = run_grover_simulation(
        digest, n, k, NoiseProfile.IDEAL, chunk_size=3,
        on_chunk=streamed.append, score_index=secret,
    )
    whole = run_grover_simulation(
        digest, n, k, NoiseProfile.IDEAL, chunk_size=10_000, score_index=secret
    )

    assert streamed, "on_chunk was never called, so nothing can stream"
    assert sum(len(batch) for batch in streamed) == len(chunked.iterations)
    for a, b in zip(chunked.iterations, whole.iterations):
        assert a.iteration == b.iteration
        assert a.target_probability == pytest.approx(b.target_probability, abs=1e-12)


def test_chunked_noisy_run_survives_the_state_carry():
    """Regression: a carried density matrix drifted off trace 1 and Aer refused it.

    Noise channels left the trace a few parts in 10^6 short, which crashed any
    noisy run long enough to need a second chunk - the whole threshold mode.
    """
    secret, n = 42, 8
    digest, k = permute(secret, n), _k_opt(n)
    profile, scale = NoiseProfile.NISQ_SUPERCONDUCTING, 0.005

    chunked = run_grover_simulation(
        digest, n, k, profile, scale, chunk_size=3, score_index=secret
    )
    whole = run_grover_simulation(
        digest, n, k, profile, scale, chunk_size=10_000, score_index=secret
    )

    assert len(chunked.iterations) == k + 1
    for a, b in zip(chunked.iterations, whole.iterations):
        # Not bit-identical under noise: renormalising the carried state
        # corrects the drift, which shifts results by about one part in 10^6.
        assert a.target_probability == pytest.approx(b.target_probability, abs=1e-4)


def test_measurement_really_collapses_the_register():
    secret, n = 7, 6
    outcomes = measure_at(
        permute(secret, n), n, _k_opt(n), NoiseProfile.IDEAL, shots=64
    )
    assert len(outcomes) == 64
    assert all(len(o) == n for o in outcomes)
    target = format(secret, f"0{n}b")
    assert sum(1 for o in outcomes if o == target) > 32  # amplified, so usually right


def test_measurement_degrades_under_hardware_noise():
    """Noise must actually reach the measured outcome, not just the plot.

    The degradation here is dominated by gate noise (the real oracle is ~1.4k
    basis gates per step at 1.2% CX error), not by readout; readout is covered
    structurally in the test below.
    """
    secret, n = 7, 6
    digest, k = permute(secret, n), _k_opt(n)
    target = format(secret, f"0{n}b")

    clean = measure_at(digest, n, k, NoiseProfile.IDEAL, shots=200)
    noisy = measure_at(digest, n, k, NoiseProfile.NISQ_SUPERCONDUCTING, 1.0, shots=200)

    clean_hits = sum(1 for o in clean if o == target)
    noisy_hits = sum(1 for o in noisy if o == target)
    assert clean_hits > 150, "the ideal run should land on the secret almost always"
    assert noisy_hits < clean_hits


def test_readout_error_reaches_the_measurement():
    """Readout error used to be dead: nothing in the app ever measured.

    measure_at performs a real measurement, so the profile's readout error is
    now attached to a `measure` instruction that actually runs.
    """
    from app.quantum.noise_models import build_noise_model

    model = build_noise_model(NoiseProfile.NISQ_SUPERCONDUCTING, 1.0)
    assert model is not None
    assert "measure" in model.noise_instructions


class _CancelAtCheck:
    """Stands in for the cancel event, and reads as set from the nth check on."""

    def __init__(self, nth: int) -> None:
        self.nth = nth
        self.checks = 0

    def is_set(self) -> bool:
        self.checks += 1
        return self.checks >= self.nth


def test_cancel_stops_the_search_between_chunks():
    digest, n = permute(42, 8), 8
    streamed: list = []
    with pytest.raises(SimulationCancelled):
        run_grover_simulation(
            digest, n, 40, NoiseProfile.IDEAL, chunk_size=5,
            on_chunk=streamed.append, cancel=_CancelAtCheck(3),
        )
    assert [chunk[-1].iteration for chunk in streamed] == [5, 10]


def test_cancel_stops_a_measurement_between_chunks():
    cancel = _CancelAtCheck(3)
    with pytest.raises(SimulationCancelled):
        measure_at(permute(42, 8), 8, 40, NoiseProfile.IDEAL, chunk_size=5, cancel=cancel)
    assert cancel.checks == 3


def test_chunked_measurement_matches_a_single_pass():
    """Splitting the circuit must not change the statistics, readout error included."""
    secret, n, shots = 7, 4, 20_000
    digest = permute(secret, n)
    profile, scale = NoiseProfile.NISQ_SUPERCONDUCTING, 0.1

    chunked = Counter(measure_at(digest, n, 3, profile, scale, shots, chunk_size=1))
    whole = Counter(measure_at(digest, n, 3, profile, scale, shots, chunk_size=10_000))

    assert chunked.total() == whole.total() == shots
    distance = sum(abs(chunked[k] - whole[k]) for k in chunked | whole) / (2 * shots)
    assert distance < 0.05  # sampling alone gives about 0.01
