"""Toy reversible block permutation used as the hashed function in the Grover attack.

``permute`` is a bijection P on n-bit words built only from Toffoli, CNOT and X, so the
exact same transformation can be run as a quantum circuit and as its own inverse.  The
"digest" of a secret x is simply ``P(x)``; the Grover oracle marks every x with
``P(x) == digest`` by running P, phase-flipping the digest basis state, then running P
backwards.  That is what lets the engine search for a preimage while being told nothing
but the digest.

This is a didactic permutation, not a cryptographic hash: it is cheap to invert
classically by running its own circuit in reverse.  The attack model is a black box - both
the classical and the quantum attacker may only query the function.
"""

from __future__ import annotations

import hashlib

from qiskit import QuantumCircuit

# Number of substitution/diffusion/constant rounds in P.
ROUNDS: int = 4

# Smallest width for which the (i+3) % n diffusion stays a genuine two-qubit CNOT.
MIN_QUBITS: int = 4


def round_constants(n: int) -> list[int]:
    """Derive the ROUNDS n-bit round constants for width ``n``.

    The constants come from SHA-256 of a fixed label so every process derives the same
    permutation without shipping a table.  SHA-256 is only a deterministic source of
    bits here; it is not the function the oracle searches over.
    """
    _check_width(n)
    mask = (1 << n) - 1
    constants = []
    for r in range(ROUNDS):
        digest = hashlib.sha256(f"qcracker-rc-{n}-{r}".encode()).digest()
        constants.append(int.from_bytes(digest, "big") & mask)
    return constants


def permute(x: int, n: int) -> int:
    """Classical reference implementation of P on an n-bit word."""
    _check_width(n)
    if not 0 <= x < (1 << n):
        raise ValueError(f"x={x} is not an {n}-bit value")

    bits = [(x >> i) & 1 for i in range(n)]
    for constant in round_constants(n):
        for i in range(n):  # non-linear layer (Toffoli)
            bits[i] ^= bits[(i + 1) % n] & bits[(i + 2) % n]
        for i in range(n):  # linear diffusion (CNOT chain)
            bits[i] ^= bits[(i + 3) % n]
        for i in range(n):  # round constant (X)
            bits[i] ^= (constant >> i) & 1
    return sum(bit << i for i, bit in enumerate(bits))


def permute_circuit(n: int, inverse: bool = False) -> QuantumCircuit:
    """Build P (or P^-1) as an n-qubit circuit of Toffoli, CNOT and X gates."""
    _check_width(n)
    qc = QuantumCircuit(n, name="P_inv" if inverse else "P")
    for constant in round_constants(n):
        for i in range(n):
            qc.ccx((i + 1) % n, (i + 2) % n, i)
        for i in range(n):
            qc.cx((i + 3) % n, i)
        for i in range(n):
            if (constant >> i) & 1:
                qc.x(i)
    return qc.inverse() if inverse else qc


def _check_width(n: int) -> None:
    if n < MIN_QUBITS:
        raise ValueError(f"num_qubits must be at least {MIN_QUBITS}, got {n}")
