# Quantum Cracker (`q-cracker`)

An interactive simulator of **Grover's algorithm performing a real pre-image attack**: the quantum engine is given only a hash digest and must find the input that produces it, racing a classical attacker that may only guess and check.

Both attackers are charged in the same currency — **hash queries** — which is the model in which Grover's quadratic speed-up is actually proven. Grover finds a 12-bit secret in ~50 queries where the classical search needs ~2,048 on average.

New to quantum computing? Start with the [learning guide](docs/LEARNING_GUIDE.md): lessons you follow in the running app, a code tour, exercises with answers and a glossary.

## What is real, what is simulated, and what is quoted

Being precise about this is the point of the project.

| | |
|---|---|
| **Real** | The oracle genuinely recomputes the hash on every branch of the superposition. The engine never receives the secret — only the digest. The classical attacker really computes hashes. Measurement really collapses the register, so readout error changes the outcome. |
| **Simulated** | There is no quantum hardware here. Qiskit Aer simulates the statevector (or density matrix) on a CPU. Noise profiles are models of hardware, not measurements of it. |
| **Quoted** | The SHA-256 attack costs come from the literature (see References). Nothing in this repository computes or verifies them. |

## The hash is a toy, and that is deliberate

The attacked function is **not SHA-256 and not cryptographic**. It is a small reversible permutation on *n* bits (4 rounds of Toffoli + CNOT + X, with round constants derived from SHA-256 of a fixed label), chosen because a simulator can afford to run it inside an oracle. It is verified to be a bijection with ~50% avalanche.

**Why not SHA-256?** A reversible SHA-256 oracle needs on the order of 2^12.6 ≈ 6,200 logical qubits [1]. Simulating that classically would mean tracking 2^6200 amplitudes — more states than there are atoms in the observable universe. It is not a matter of waiting for a faster laptop; it is impossible in principle on any classical machine. This project therefore attacks a function small enough to simulate, and quotes the real SHA-256 numbers separately.

**The attack rules.** The permutation is invertible by running its own circuit backwards, so both attackers are restricted to **querying** it as a black box. That is exactly the setting of Grover's proof, and it is stated here rather than hidden.

## Measured results

Ideal simulation, one run per row, on 8 CPU threads:

| Register | Search space | Grover queries (k_opt) | P(secret) at k_opt | Simulation wall time |
|---|---|---|---|---|
| 12 qubits | 4,096 | 50 | 0.9999 | 0.85 s |
| 14 qubits | 16,384 | 100 | 1.0000 | 4.2 s |
| 16 qubits | 65,536 | 201 | 1.0000 | 29 s |

The 12-qubit run recovers secret `2067` from digest `2228` alone. Simulating in chunks is numerically identical to a single pass (max difference 0.0), so streaming costs nothing in accuracy.

### Noise destroys it, and you can measure how far off we are

At their published error rates none of the modelled profiles leaves anything to measure: the final distribution is indistinguishable from uniform. The interesting question is therefore *how much better* hardware would have to be. Scaling every error rate by a multiplier and re-running an 8-qubit search gives the highest P(secret) reached within 12 iterations (exact density matrix, uniform floor = 0.0039). Under noise that peak comes before iteration 12:

| Error-rate multiplier | NISQ superconducting | Trapped ion |
|---|---|---|
| ×0.000 | 0.9999 | 0.9999 |
| ×0.001 | 0.8737 | 0.9755 |
| ×0.005 | **0.5311** | 0.8835 |
| ×0.01 | 0.3110 | 0.7824 |
| ×0.05 | 0.0347 | **0.3384** |
| ×0.25 | 0.0055 | 0.0397 |
| ×1.00 (as published) | 0.0041 | 0.0074 |

To recover the secret with better-than-even odds on this toy 8-qubit problem, superconducting error rates would have to improve by roughly **200×**, and trapped-ion rates by roughly **30×**. That is the honest headline, and it is why the noise mode is a **threshold explorer** rather than a game you can win at today's error rates.

A fair warning about wall-clock time: simulating Grover is far *slower* than simply running the classical search, because simulating a quantum computer costs O(2ⁿ) per gate. The quadratic speed-up is in **queries**, not in seconds on this laptop.

## Architecture

- **`backend/app/quantum/cipher.py`** — the toy permutation, as a classical reference and as a quantum circuit. The two are tested to agree.
- **`backend/app/quantum/grover_engine.py`** — oracle (`P` → phase-flip the digest → `P⁻¹`), diffusion, and a single-pass Aer run that snapshots probabilities after every iteration. Long runs are simulated in chunks with the state carried across calls, so frames stream while the simulation is still going.
- **`backend/app/quantum/noise_models.py`** — `IDEAL`, `TRAPPED_ION`, `NISQ_SUPERCONDUCTING` and `HIGH_NOISE_STRESS` profiles with a tunable error-rate multiplier, plus a verified 27-qubit IBM heavy-hex coupling map. Noisy runs use exact density-matrix simulation and are capped at 8 qubits, since the cost grows as O(4ⁿ).
- **`backend/app/classical/classical_sim.py`** — the classical attacker, walking the search space in a pseudo-random full cycle so its cost does not depend on where the secret sits.
- **`backend/app/main.py`** — FastAPI server. Acts as **referee**: it hashes the secret, passes only the digest to the engine, and uses the secret afterwards solely to score the attack for the UI.
- **`frontend/`** — Next.js 16 + React 19 + TypeScript + Tailwind + Recharts.

## Limitations

- The attacked function is a toy permutation, not a cryptographic hash. Results say nothing about the security of any real system.
- The classical attacker is restricted to black-box queries. Given the circuit it could invert the permutation directly.
- The quantum "advantage" shown is in query count. In wall-clock terms the classical attacker wins, because the quantum side is being simulated.
- Noise profiles are plausible models, not calibration data from a real device.
- Maximum register is 16 qubits (65,536 candidates); noisy simulation is capped at 8.
- The backend runs at most two simulations at once; further requests wait for a free slot.
- Passwords longer than the register are truncated for simulation; the full-length figures shown are extrapolations computed in log space, not simulations.

## Quick start (Windows PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cd ..

npm install
npm --prefix frontend install

npm run test:quantum   # unit tests
npm run dev            # FastAPI on :8000, Next.js on :3000
```

## References

[1] M. Amy, O. Di Matteo, V. Gheorghiu, M. Mosca, A. Parent, J. Schanck, "Estimating the cost of generic quantum pre-image attacks on SHA-2 and SHA-3", SAC 2016. [arXiv:1603.09383](https://arxiv.org/abs/1603.09383) — SHA-256 pre-image circuit ≈ 2^153.8 surface-code cycles deep, ≈ 2^12.6 logical qubits, ≈ 2^128 queries.

[2] L. K. Grover, "A fast quantum mechanical algorithm for database search", STOC 1996. [arXiv:quant-ph/9605043](https://arxiv.org/abs/quant-ph/9605043)

## License

[MIT](LICENSE)
