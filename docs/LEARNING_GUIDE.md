# Learning guide

A path through this project from "what is a qubit" to "why does noise ruin it", using the running app and the real code. The [README](../README.md) says what the project is and how to install it. This guide teaches what is inside it.

**You need:** basic Python and high-school trigonometry. No physics. Vectors help, but each step is also shown with numbers.

**How to use it:** start the app (`npm run dev`, then open http://localhost:3000) and keep it next to this page. Each lesson has four parts: the idea, what to do in the app, where it lives in the code, and a question to check yourself.

| If you want to | Read |
|---|---|
| Understand the idea | Lessons 1 to 6 |
| Understand why it doesn't break real passwords today | Lessons 7 to 9 |
| Read the code | [Code tour](#code-tour) |
| Practice | [Exercises](#exercises) |
| Look up a word | [Glossary](#glossary) |

---

## The whole project in one picture

```mermaid
flowchart LR
    You["You type a secret: 42"] --> Ref["Referee (main.py)<br/>hashes it once"]
    Ref -->|"digest 61 only"| G["Grover engine<br/>quantum attacker"]
    Ref -->|"digest 61 only"| C["Classical attacker<br/>tries keys one by one"]
    G -->|"probabilities after each iteration"| Score["Referee scores both"]
    C -->|"one real guess per iteration"| Score
    Score --> UI["Browser"]
```

You know the secret and the referee knows the secret. **The two attackers only ever get the digest.** If you remember one design decision, remember that one. Without it, the demo would be finding something it had already been told.

---

## Lesson 1: The problem is a search with no clues

**Idea.** A hash turns an input into a digest. Going forward is easy. Going backward ("which input gives digest 61?") is the **preimage problem**. If you may only *call* the function and not look inside it (a **black box**), no guess tells you anything about the next one. The only strategy is to try keys.

With `N` possible keys, a classical search needs about `N / 2` tries on average. Each extra bit doubles the work.

**In the app.** In Race, choose `427`. The settings say 12 qubits and 4,096 keys, and the axis ends at 2,048, which is `N / 2`. Open the **Query log** and look at the classical "Its hash" column. Wrong keys give unrelated hashes, so there is no "getting warmer".

**In the code.** [`cipher.py`](../backend/app/quantum/cipher.py), function `permute`. It is the toy hash: four rounds of three simple steps.

| Step | Gate | Purpose |
|---|---|---|
| `bits[i] ^= bits[i+1] & bits[i+2]` | Toffoli | Makes it non-linear |
| `bits[i] ^= bits[i+3]` | CNOT | Spreads each bit to the others |
| `bits[i] ^= constant` | X | Breaks symmetry between rounds |

> **Important.** This hash is a *permutation* and can be run backward, so it is not secure. Both attackers have agreed not to look inside. SHA-256 has no known shortcut like that.

**Check yourself.** Why does the classical attacker try keys in a scrambled order instead of 0, 1, 2, …?

<details><summary>Answer</summary>

So the result doesn't depend on which secret you picked. Counting up from 0 would find `000` at once and `999` late. The scrambled walk in [`classical_sim.py`](../backend/app/classical/classical_sim.py) starts at a random key and moves by a random odd stride. An odd stride visits every key exactly once when `N` is a power of two.
</details>

---

## Lesson 2: Qubits, amplitudes and superposition

**Idea.** An `n`-bit register holds one of `2ⁿ` values. An `n`-**qubit** register is described by `2ⁿ` numbers at once, one per value. These numbers are **amplitudes**. Two rules matter:

1. The probability of measuring a value is its amplitude **squared**.
2. Amplitudes can be **negative**, so they can cancel or reinforce each other. Probabilities can't.

Rule 2 is the entire source of quantum speed-up here.

Grover begins with every key equally likely. This is a **uniform superposition**. For 4 qubits there are 16 keys, each with amplitude `0.25` and probability `0.25² = 6.25%`.

**In the app.** Open **Over-rotation** and pick `42`, then press **Load iterations**. At iteration 0 the chance is 0.39%, which is `1 / 256`: pure guessing.

**In the code.** `qc.h(range(num_qubits))` in [`grover_engine.py`](../backend/app/quantum/grover_engine.py). One Hadamard gate per qubit creates the uniform superposition.

**Check yourself.** "A quantum computer tries all keys at once and reads out the right one." What is wrong with that?

<details><summary>Answer</summary>

The first half is loosely true, but measuring returns *one* key at random. At iteration 0 that is no better than guessing. The work is in making the right key's amplitude large *before* you measure.
</details>

---

## Lesson 3: The oracle marks the answer without knowing it

**Idea.** The **oracle** flips the sign of the amplitude of the right key and leaves the rest alone. It doesn't need to know the key. It needs to *recognize* it:

1. Run the hash `P` on the superposition. Every branch now holds its own digest.
2. Flip the sign of the branch whose digest equals the target.
3. Run `P` backward, so each branch holds its key again.

The probabilities haven't changed at all, because `(−0.25)² = 0.25²`. The mark is invisible to a measurement. Lesson 4 makes it visible.

**In the code.** `build_oracle(digest, num_qubits)` does exactly those three steps. Look at its arguments: the secret isn't one of them. The test `test_oracle_is_built_from_the_digest_alone` guards this.

**A detail worth knowing.** The app counts one oracle call as one query, which is the standard model. Physically, each call runs `P` *and* its reverse, so a real device would do about twice the hash work per query. A constant factor like this doesn't change the square-root scaling.

**Check yourself.** Why must step 3 undo the hash? Why not leave the digest there?

<details><summary>Answer</summary>

The next step compares amplitudes *between keys*. That only works if the register holds keys again. Undoing temporary work so that branches can interfere is called **uncomputation**, and it appears in almost every quantum algorithm.
</details>

---

## Lesson 4: Diffusion turns the mark into probability

**Idea.** The **diffusion** step replaces each amplitude `a` by `2 × mean − a`: it reflects every amplitude around the average. The marked one is far below the average, so it lands far above it.

Follow one iteration with 16 keys:

| Step | The right key | Each of the other 15 | Mean |
|---|---|---|---|
| Start | 0.25 | 0.25 | 0.25 |
| After the oracle | **−0.25** | 0.25 | 0.21875 |
| After diffusion | **0.6875** | 0.1875 | |

The chance of the right key goes from `6.25%` to `0.6875² = 47.27%` with one query.

**In the app.** In Race, choose `7` (4 qubits), set the iteration limit to 1 and start. The result is 47.27%. The app ran a full circuit simulation and got the number you can do by hand.

**In the code.** `build_diffusion` in [`grover_engine.py`](../backend/app/quantum/grover_engine.py). One Grover iteration is `oracle + diffusion`, built in `build_single_grover_step`.

**Check yourself.** Do the second iteration by hand, starting from 0.6875 and 0.1875.

<details><summary>Answer</summary>

After the oracle: −0.6875 and 0.1875. Mean = (15 × 0.1875 − 0.6875) / 16 = 0.1328. After diffusion the right key has 2 × 0.1328 + 0.6875 = 0.9531, so the chance is 90.84%.
</details>

---

## Lesson 5: It is a rotation, so you can go too far

**Idea.** The state is always a mix of two directions: "the secret" (up) and "everything else" (right). Each iteration rotates the arrow by the same angle, `2θ`, where `sin θ = 1 / √N`. So after `k` iterations:

```
chance of the secret = sin²((2k + 1) · θ)
```

The best moment is when the arrow points straight up, at 90°. That gives

```
best k ≈ (π / 4) · √N
```

This is where the square root comes from: the arrow must turn a fixed 90°, in steps of size about `2 / √N`.

| Secret | Qubits | Keys `N` | Best `k` | Classical average `N / 2` |
|---|---|---|---|---|
| `7` | 4 | 16 | 3 | 8 |
| `42` | 8 | 256 | 12 | 128 |
| `427` | 12 | 4,096 | 50 | 2,048 |
| `cat` | 15 | 32,768 | 142 | 16,384 |
| `Se` | 16 | 65,536 | 201 | 32,768 |

Add 2 qubits and the classical cost grows 4 times, but Grover's only 2 times.

**In the app.** Over-rotation with `42`:

| Iteration | Chance | What happened |
|---|---|---|
| 0 | 0.39% | Guessing |
| 6 | 52.76% | Half the steps, already better than even |
| 12 | >99.99% | Straight up, the best moment |
| 18 | 54.21% | Too far |
| 25 | 0.23% | Worse than guessing |
| 28 | 16.87% | Coming around again |

More computing made the answer *worse*. That is very unlike classical programs.

**In the code.** `encode_password` in [`encoder.py`](../backend/app/quantum/encoder.py) computes `optimal_iterations`. The dashed theory line in the chart uses the formula above (`idealAngle` in [`grover.ts`](../frontend/src/lib/grover.ts)), and the solid line is the simulation. They should sit on each other.

**Check yourself.** With 2 qubits (4 keys), what is the chance after exactly one iteration?

<details><summary>Answer</summary>

`sin θ = 1/2`, so `θ = 30°` and `3θ = 90°`. The chance is exactly 100%. (The app's smallest register is 4 qubits, so this one is for paper.)
</details>

---

## Lesson 6: Measurement gives one answer and ends the run

**Idea.** You can't look at the amplitudes. **Measuring** returns a single key, chosen at random by its probability, and destroys the superposition. To learn the probabilities you would prepare and measure the state many times. Each repeat is called a **shot**.

The curves in the app are something a real device could never show you while running. They exist because this is a simulation, and because the referee knows which key to watch.

**In the app.** Over-rotation with `42`: go to iteration 6 and press **Measure once** several times. Sometimes you get 42, sometimes not. Then press **Measure 100 times** and compare the bars with the outlined predictions. Repeat at iteration 12.

**In the code.** `measure_at` in [`grover_engine.py`](../backend/app/quantum/grover_engine.py). It really samples the simulated register instead of rolling dice against the known answer.

**Check yourself.** You measured a wrong key. How would a real attacker, with no referee, notice?

<details><summary>Answer</summary>

Hash it once and compare it with the digest. Checking an answer is cheap. If it's wrong, run the algorithm again.
</details>

---

## Lesson 7: Noise

**Idea.** Real gates are slightly wrong, and qubits forget their state over time (**decoherence**). One iteration of the toy oracle at 12 qubits is 316 gates on paper, but 8,419 once translated for real hardware, and 50 iterations are needed. Tiny errors pile up until every key is equally likely again.

The app models three kinds of error:

| Error | Meaning | Parameter |
|---|---|---|
| Depolarizing | A gate sometimes scrambles its qubits | `p_1q`, `p_2q` |
| Relaxation | Qubits decay while gates run | `T1`, `T2`, gate times |
| Readout | The measurement reports the wrong bit | readout matrix |

**In the app.** Open **Noise threshold**, pick **NISQ superconducting** with the secret `42`, and try these. The peak chance you should see:

| Error scale | NISQ superconducting | Trapped ion |
|---|---|---|
| ×0.005 | 53.4% | 88.3% |
| ×0.01 | 31.4% | 78.2% |
| ×0.02 | 13.7% | 62.3% |
| ×0.05 | 3.5% | 33.8% |

`×1` is the profile's stated error rate. Superconducting hardware crosses 50% near ×0.005, which is about **200 times better** than its stated rate.

The profiles are plausible models, not measurements of a particular machine.

**In the code.** [`noise_models.py`](../backend/app/quantum/noise_models.py). Noisy runs use a **density matrix**, which tracks "which state, with what uncertainty". It needs `4ⁿ` numbers instead of `2ⁿ`, so noisy runs stop at 8 qubits.

**Check yourself.** With noise, is running the theoretical best number of iterations still the best choice?

<details><summary>Answer</summary>

Not necessarily. Each iteration adds signal *and* error. With enough noise the peak comes earlier, and stopping early beats following the formula. Exercise 6 lets you see it.
</details>

---

## Lesson 8: What real hardware would need

**Idea.** A chip can't run "Toffoli between any three qubits". It supports a few gates between neighbors. **Transpiling** rewrites the circuit for the chip and inserts extra gates to move qubits next to each other.

Even then, raw qubits are too noisy. **Error correction** combines many physical qubits into one reliable **logical** qubit. This project assumes about 1,250 physical qubits per logical one.

**In the app.** Run Race with `427`, then open **Circuit** (gates before and after) and **Hardware cost** (12 logical qubits become 15,000 physical ones).

**In the code.** [`estimator.py`](../backend/app/quantum/estimator.py). `estimate_circuit_metrics` really transpiles the circuit onto a 27-qubit map. The surface-code figure is a simple multiplication, not a simulation.

---

## Lesson 9: Does this break passwords?

**Idea.** Not this, and not soon. Keep three groups of claims apart:

| | Example | Status |
|---|---|---|
| Measured here | 50 queries find a 12-bit secret | Run it yourself |
| Proven theory | Black-box search needs on the order of `√N` queries, and no quantum algorithm does better | Mathematics |
| Quoted estimates | SHA-256 needs about 2^12.6 logical qubits and 2^128 queries | From a paper, not computed here |

Grover turns 256-bit security into roughly 128-bit security, and 2^128 is still far out of reach. The usual defense is to use longer keys and digests.

Weak passwords are a different story, and a classical one. The app estimates that a 100 GH/s cluster finds a random 56-bit secret under plain SHA-256 in about 4 days. That is why real systems store passwords with deliberately slow, salted hashes such as Argon2 or bcrypt.

**Wall-clock honesty.** On your laptop the classical attacker wins on the clock, because simulating a quantum computer is exponentially expensive. The advantage shown here is in the *number of queries* only.

---

## Common misunderstandings

| You may hear | Better |
|---|---|
| "It tries every key in parallel and picks the right one" | It makes the right key's amplitude grow through interference |
| "More iterations are safer" | Past the best iteration, the chance falls |
| "It's exponentially faster" | It's quadratically faster: `√N` instead of `N`. Shor's algorithm is a different one, for factoring |
| "The oracle must know the answer" | It only needs to recognize it, as a hash check does |
| "The app proves quantum computers beat my laptop" | It shows a query count on a simulated machine |

---

## Code tour

Read in this order. Each file builds on the one before.

| # | File | Look for |
|---|---|---|
| 1 | [`quantum/encoder.py`](../backend/app/quantum/encoder.py) | How `42` becomes `01000010`, and the best `k` |
| 2 | [`quantum/cipher.py`](../backend/app/quantum/cipher.py) | The same hash twice: as Python and as a circuit |
| 3 | [`classical/classical_sim.py`](../backend/app/classical/classical_sim.py) | The odd-stride walk |
| 4 | [`quantum/grover_engine.py`](../backend/app/quantum/grover_engine.py) | Oracle, diffusion, and running in chunks |
| 5 | [`quantum/noise_models.py`](../backend/app/quantum/noise_models.py) | The profile table and `error_scale` |
| 6 | [`quantum/estimator.py`](../backend/app/quantum/estimator.py) | What is measured and what is quoted |
| 7 | [`main.py`](../backend/app/main.py) | The referee, and frames over a WebSocket |
| 8 | [`useCrackSocket.ts`](../frontend/src/hooks/useCrackSocket.ts) | The browser's side of the connection |
| 9 | [`page.tsx`](../frontend/src/app/page.tsx) | How the settings, views and tabs fit together |

### Follow one secret through the system

You type `42` and press **Start race**:

1. `page.tsx` sends `{password: "42", charset: "PIN", …}` over the WebSocket.
2. `encode_password` writes each digit as 4 bits: `4 → 0100`, `2 → 0010`, giving `01000010`, which is 66. So `n = 8`, `N = 256`, best `k = 12`.
3. `permute(66, 8)` returns the digest, **61**. The search works from this number.
4. `run_grover_simulation(61, 8, 12, …)` runs in a background thread and hands back a batch of iterations at a time.
5. For each iteration, `main.py` gives the classical attacker one real guess and sends a **frame** to the browser.
6. The last frame waits for `estimate_circuit_metrics`, so it can carry the gate counts.

You'll notice that `secret_index` is also passed to the engine in step 4. It is only used to *report* the secret's probability for the chart. Check `test_search_works_without_any_scoring_hint`, which runs the search without it.

> **Bit order.** Bitstrings are printed with the highest bit first, but Qiskit's qubit 0 is the *lowest* bit. This mismatch is the most common source of bugs in beginner Qiskit code.

### Tests are lessons too

Run them with `npm run test:quantum`. These are the most instructive:

| Test | Teaches |
|---|---|
| `test_quantum_circuit_matches_classical_reference` | A circuit can be checked against ordinary code |
| `test_avalanche_flips_about_half_the_output_bits` | Why guesses give no hints |
| `test_amplification_starts_at_uniform_and_peaks_at_k_opt` | Lesson 5 as code |
| `test_over_rotation_falls_back_past_the_optimum` | Going too far |
| `test_readout_error_reaches_the_measurement` | Noise at measurement time |

---

## Exercises

Exercises 1 to 5 use Python. Open a prompt **in the `backend` folder** and paste the code:

```powershell
.\.venv\Scripts\python.exe
```

If a block ends inside a loop, press Enter once more to run it. The exercises don't change any project files.

### 1. Break the toy hash by hand (easy)

Print the whole 4-bit hash as a table. Which input gives digest 15?

```python
from app.quantum.cipher import permute
print([permute(x, 4) for x in range(16)])
```

<details><summary>Answer</summary>

`[7, 14, 10, 1, 4, 12, 11, 15, 6, 0, 9, 5, 2, 13, 3, 8]`. Digest 15 is at position 7, so the secret is 7. Every number from 0 to 15 appears once, which is what "permutation" means. You also just did the classical attack.
</details>

### 2. Write Grover in a few lines (medium)

You don't need a quantum library, only the two rules from Lessons 3 and 4. Fill in the two missing lines, then compare with the app at 8 qubits.

```python
import numpy as np
from app.quantum.cipher import permute

n, digest = 8, 61
N = 2 ** n
hashes = np.array([permute(x, n) for x in range(N)])
amp = np.full(N, 1 / np.sqrt(N))

for k in range(1, 13):
    pass  # oracle: flip the sign where hashes == digest
    pass  # diffusion: reflect every amplitude around the mean

best = int(np.argmax(amp ** 2))
print(best, format(best, "08b"), amp[best] ** 2)
```

<details><summary>Answer</summary>

```python
import numpy as np
from app.quantum.cipher import permute

n, digest = 8, 61
N = 2 ** n
hashes = np.array([permute(x, n) for x in range(N)])
amp = np.full(N, 1 / np.sqrt(N))

for k in range(1, 13):
    amp[hashes == digest] *= -1
    amp = 2 * amp.mean() - amp

best = int(np.argmax(amp ** 2))
print(best, format(best, "08b"), amp[best] ** 2)
```

It prints `66 01000010 0.9999…`. Read in groups of four bits, that is `4` and `2`. Notice the cheat: building `hashes` already computed all 256 hashes. That is exactly why simulating a quantum computer is slow.
</details>

### 3. How lucky can the classical side get? (easy)

In Race with `427`, Grover uses 50 queries. How often would the classical attacker win within 50?

```python
from app.classical.classical_sim import ClassicalAttacker
runs = [ClassicalAttacker(412, 12, seed=s).advance(4096).found_at_query for s in range(400)]
print(sum(runs) / len(runs), sum(r <= 50 for r in runs) / len(runs))
```

<details><summary>Answer</summary>

The average is close to 2,048. Theory says the chance to win within 50 queries is `50 / 4096 = 1.2%`. Your 400 runs will scatter around that.
</details>

### 4. Is the "best" iteration really the cheapest? (hard)

You may stop early, measure, check, and start over if the key is wrong. The average cost is then `k / P(k)` queries. Find the `k` that minimizes it for 12 bits.

```python
import math
theta = math.asin(1 / math.sqrt(4096))
P = lambda k: math.sin((2 * k + 1) * theta) ** 2
k = min(range(1, 60), key=lambda k: k / P(k))
print(k, P(k), k / P(k))
```

<details><summary>Answer</summary>

`k = 37`, with an 84.9% chance, costs about 43.6 queries on average. Going all the way to 50 costs 50. The last iterations add little probability, so restarting is slightly cheaper. (This ignores the one extra query to check each answer.)
</details>

### 5. How many rounds does a hash need? (medium)

Flip one input bit and count how many of the 12 output bits change. A good hash changes about half. Try fewer rounds.

```python
from app.quantum import cipher

def avalanche(n=12):
    changed = total = 0
    for x in range(0, 2 ** n, 7):
        for b in range(n):
            changed += bin(cipher.permute(x, n) ^ cipher.permute(x ^ (1 << b), n)).count("1")
            total += n
    return changed / total

for rounds in (1, 2, 4):
    cipher.ROUNDS = rounds
    print(rounds, round(avalanche(), 3))
```

<details><summary>Answer</summary>

One round gives about 0.378, two about 0.498 and four about 0.5. Two rounds already look well mixed on this test, but passing one statistical test doesn't make a hash secure. More rounds also mean a longer oracle, and so more noise. Close Python afterward, because this changed `ROUNDS` in memory.
</details>

### 6. Noise and the best moment to stop (medium, in the app)

In **Noise threshold**, use `42`, **NISQ superconducting**, ×0.05. Where does the solid line peak: before, at or after iteration 12? Then try ×0.005.

<details><summary>Answer</summary>

At ×0.05 the peak is at iteration 3, and at ×0.005 it is at iteration 10. Both come before 12. The gap to the dashed line grows with every iteration because errors accumulate. When the error added by one more step outweighs the amplitude it gains, the curve turns down.
</details>

### 7. Find the trapped-ion threshold (easy, in the app)

Predict the error scale where trapped ion crosses 50%, then find the two neighboring slider steps around it.

<details><summary>Answer</summary>

It works at ×0.02 (62.3%) and fails at ×0.05 (33.8%). The crossing is in between, close to the README's figure of about 30 times better than the stated rate.
</details>

### 8. Change the project (open-ended)

- Add a secret with two valid keys to your program from Exercise 2, by marking two positions. The best `k` becomes `(π/4)·√(N/2)`. Check it.
- Add a fourth noise profile to `noise_models.py`. Where else must it be listed before the browser can choose it?
- Plot `k / P(k)` from Exercise 4 for several sizes. Does the best `k` stay at the same fraction of `√N`? (It should settle near 0.58.)

---

## Glossary

| Term | Meaning |
|---|---|
| **Amplitude** | The number attached to each value of a register. Its square is a probability. It can be negative |
| **Amplitude amplification** | Growing the right amplitude step by step. What Grover does |
| **Basis state** | One definite value of the register, written `\|01000010⟩` |
| **Black box** | A function you may call but not inspect |
| **CNOT / CX** | A gate that flips one qubit if another is 1 |
| **Decoherence** | The loss of quantum behavior through contact with the environment |
| **Density matrix** | A description of a quantum state that includes uncertainty from noise |
| **Depth** | The number of gate layers that must run one after another |
| **Digest** | The output of a hash |
| **Hadamard (H)** | The gate that turns a definite bit into an equal superposition |
| **Interference** | Amplitudes adding up or canceling |
| **`k`, best `k`** | Number of Grover iterations, and the one with the highest chance |
| **Logical / physical qubit** | An error-corrected qubit, and the many noisy ones it is made from |
| **NISQ** | "Noisy intermediate-scale quantum": today's machines, without full error correction |
| **Oracle** | The circuit that marks the right answer by flipping its sign |
| **Preimage** | An input that produces a given digest |
| **Query** | One use of the hash. The currency of the race |
| **Shot** | One prepare-and-measure repetition |
| **Superposition** | A state with several non-zero amplitudes |
| **T1, T2** | How long a qubit keeps its value, and how long it keeps its phase |
| **Toffoli / CCX** | A gate that flips a qubit if two others are 1. A reversible AND |
| **Transpile** | Rewrite a circuit for a specific chip |
| **Uncomputation** | Running steps backward to clean up temporary results |

In the app, the dial's `|ω⟩` is the secret and `|s′⟩` is the equal mix of every other key.

---

## Where to go next

**Start here**
- [But what is quantum computing? (Grover's Algorithm)](https://www.youtube.com/watch?v=RQWpF2Gb-gU), a visual explanation of the rotation picture
- [How the quantum search algorithm works](https://quantum.country/search), an interactive essay
- [Quirk](https://algassert.com/quirk), a circuit simulator in the browser. Build a 2-qubit Grover and watch Lesson 5's 100%

**Go deeper**
- [IBM Quantum Learning](https://quantum.cloud.ibm.com/learning) for courses, and the [Qiskit documentation](https://docs.quantum.ibm.com) for the library used here
- Nielsen and Chuang, *Quantum Computation and Quantum Information*, the standard textbook

**Papers**
- Grover, 1996: [A fast quantum mechanical algorithm for database search](https://arxiv.org/abs/quant-ph/9605043)
- Boyer et al., 1996: [Tight bounds on quantum searching](https://arxiv.org/abs/quant-ph/9605034). Covers several solutions and stopping early, as in Exercises 4 and 8
- Bennett et al., 1997: [Strengths and Weaknesses of Quantum Computing](https://arxiv.org/abs/quant-ph/9701001). Why black-box search can't beat `√N`
- Amy et al., 2016: [Estimating the cost of generic quantum pre-image attacks on SHA-2 and SHA-3](https://arxiv.org/abs/1603.09383). The source of the SHA-256 figures
- Preskill, 2018: [Quantum Computing in the NISQ era and beyond](https://arxiv.org/abs/1801.00862)
- Fowler et al., 2012: [Surface codes](https://arxiv.org/abs/1208.0928), the error correction behind Lesson 8
