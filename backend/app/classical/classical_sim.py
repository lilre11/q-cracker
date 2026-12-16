"""Classical brute-force attacker, run in the same black-box query model as Grover.

Both attackers may only QUERY the hash function (here the toy reversible
permutation ``permute``); neither may inspect or invert it. This is the setting
in which Grover's quadratic speedup is actually proven, so the race is counted
in oracle queries rather than wall-clock seconds:

* Grover needs about 0.785 * sqrt(N) queries,
* the classical attacker needs about N / 2 queries on average.

The API grants this attacker exactly one query per Grover iteration, so both
sides are charged in the same currency.

The attacker does real work: every query computes ``permute(key, n)`` and
compares it with the target digest. ``current_key`` is the key tested last and,
once ``found`` is True, it is the true preimage.

Search order. Scanning 0, 1, 2, ... would make the outcome depend on where the
secret happens to sit ("000" found instantly, "999" never). Instead the keys are
visited in a pseudo-random order seeded per run: the odd-stride walk

    x_i = (start + i * stride) mod N,   N = 2**n,   stride odd

``stride`` is odd, hence coprime to the power-of-two N, so i -> i * stride is a
bijection on Z_N and the walk is a full cycle: it visits every key exactly once
in N steps. Because ``start`` and ``stride`` are drawn from the seed, the secret's
position in the walk is uniform and the expected query count is N / 2 whatever
the secret is.
"""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass
from functools import lru_cache

from app.quantum.cipher import permute

DEFAULT_GPU_CLUSTER_GHS = 100.0  # 100 GH/s benchmarked SHA-256 GPU cluster


@dataclass(frozen=True)
class ClassicalState:
    queries_used: int
    current_key: int  # key tested last (0 before the first query)
    current_digest: int  # permute(current_key, n) (0 before the first query)
    found: bool
    found_at_query: int | None
    total_keys: int
    percent_searched: float
    expected_queries: float
    keys_per_second: float


class ClassicalAttacker:
    """Black-box brute-force search over a seeded full-cycle walk of the key space."""

    def __init__(self, digest: int, num_qubits: int, seed: int = 0) -> None:
        self._digest = digest
        self._n = num_qubits
        self._total = 1 << num_qubits
        self._mask = self._total - 1
        rng = random.Random(seed)
        self._stride = rng.randrange(self._total) | 1  # odd => full cycle mod 2**n
        self._next_key = rng.randrange(self._total)  # walk position i = 0
        self._used = 0
        self._last_key = 0
        self._last_digest = 0
        self._found = False
        self._found_at: int | None = None

    def advance(self, queries: int) -> ClassicalState:
        """Perform up to ``queries`` more real queries; stop once found or after N total."""
        if queries < 0:
            raise ValueError("queries must be non-negative")
        budget = 0 if self._found else min(queries, self._total - self._used)
        for _ in range(budget):
            key = self._next_key
            digest = permute(key, self._n)
            self._used += 1
            self._last_key = key
            self._last_digest = digest
            if digest == self._digest:
                self._found = True
                self._found_at = self._used
                break
            self._next_key = (key + self._stride) & self._mask
        return self.state()

    def state(self) -> ClassicalState:
        return ClassicalState(
            queries_used=self._used,
            current_key=self._last_key,
            current_digest=self._last_digest,
            found=self._found,
            found_at_query=self._found_at,
            total_keys=self._total,
            percent_searched=self._used / self._total * 100.0,
            expected_queries=expected_classical_queries(self._n),
            keys_per_second=measured_keys_per_second(self._n),
        )


def expected_classical_queries(num_qubits: int) -> float:
    """Expected queries for a classical search of a 2**n space: N / 2."""
    return (1 << num_qubits) / 2.0


@lru_cache(maxsize=None)
def measured_keys_per_second(num_qubits: int, sample: int = 20000) -> float:
    """Measured throughput of the toy permutation on this machine (queries per second).

    Cached per (num_qubits, sample) so repeated state() calls stay cheap and equal.
    """
    mask = (1 << num_qubits) - 1
    start = time.perf_counter()
    for i in range(sample):
        permute(i & mask, num_qubits)
    elapsed = time.perf_counter() - start
    return sample / max(elapsed, 1e-9)


def estimated_sha256_seconds(
    full_num_qubits: int, gpu_cluster_ghs: float = DEFAULT_GPU_CLUSTER_GHS
) -> float:
    """Real-world time for a classical SHA-256 brute force of a ``full_num_qubits``-bit space.

    This is the honest "what would real hardware cost" figure: expected 2**bits / 2
    hashes at ``gpu_cluster_ghs`` GH/s. It describes real SHA-256 on classical
    hardware and has nothing to do with the toy permutation the simulator attacks.

    Computed in log2 space; returns ``math.inf`` only if the result overflows a float.
    """
    if gpu_cluster_ghs <= 0:
        raise ValueError("gpu_cluster_ghs must be positive")
    log2_seconds = (full_num_qubits - 1) - math.log2(gpu_cluster_ghs * 1e9)
    try:
        return 2.0**log2_seconds
    except OverflowError:
        return math.inf
