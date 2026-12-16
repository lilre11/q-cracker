"""Tests for the toy reversible permutation the attack actually targets.

This is NOT a cryptographic hash. It is a small bijection built from Toffoli,
CNOT and X gates, chosen because a quantum simulator can afford to run it
inside a Grover oracle. Its only job is to be a well-defined function that
both attackers may query.
"""

from __future__ import annotations

import numpy as np
import pytest
from qiskit import QuantumCircuit
from qiskit_aer import AerSimulator

from app.quantum.cipher import ROUNDS, permute, permute_circuit


def test_permutation_is_a_bijection_at_12_bits():
    images = [permute(x, 12) for x in range(4096)]
    assert len(set(images)) == 4096
    assert all(0 <= y < 4096 for y in images)


def test_avalanche_flips_about_half_the_output_bits():
    """A one-bit input change should scramble roughly half the output."""
    flips = [
        bin(permute(x, 12) ^ permute(x ^ (1 << b), 12)).count("1")
        for x in range(0, 4096, 7)
        for b in range(12)
    ]
    assert 5.0 <= float(np.mean(flips)) <= 7.0


def test_permute_is_deterministic():
    assert permute(1234, 12) == permute(1234, 12)
    # Width matters: the same integer under a different register size differs.
    assert permute(5, 8) != permute(5, 12)


@pytest.mark.parametrize("x", [0, 1, 7, 1234, 2067, 4095])
def test_quantum_circuit_matches_classical_reference(x):
    """The circuit the oracle runs must compute exactly what permute() says."""
    n = 12
    qc = QuantumCircuit(n)
    for i in range(n):
        if (x >> i) & 1:
            qc.x(i)
    qc.compose(permute_circuit(n), inplace=True)
    qc.save_statevector()

    sv = np.asarray(AerSimulator(method="statevector").run(qc).result().data(0)["statevector"])
    assert int(np.argmax(np.abs(sv))) == permute(x, n)


def test_inverse_circuit_undoes_the_permutation():
    n = 8
    qc = QuantumCircuit(n)
    qc.h(range(n))
    qc.compose(permute_circuit(n), inplace=True)
    qc.compose(permute_circuit(n, inverse=True), inplace=True)
    qc.save_statevector()

    sv = np.asarray(AerSimulator(method="statevector").run(qc).result().data(0)["statevector"])
    # Back to the uniform superposition we started from.
    assert np.allclose(np.abs(sv), 1.0 / np.sqrt(2**n), atol=1e-9)


def test_rounds_is_declared():
    assert isinstance(ROUNDS, int) and ROUNDS >= 1
