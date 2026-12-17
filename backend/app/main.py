"""FastAPI ASGI server: health, streaming Grover attack, and real measurement.

Roles are deliberately separated here. This module is the REFEREE: it knows the
secret, because the user typed it. It hashes the secret once and hands the
quantum engine nothing but the resulting digest. The engine is the ATTACKER and
must find the preimage by search.

The secret is used afterwards only to score the attack for the UI (plotting
P(target)) and to decide whether a measurement outcome was correct.
"""

from __future__ import annotations

import asyncio
import json
import os
import random
import threading
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

import qiskit_aer
from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from app.classical.classical_sim import (
    ClassicalAttacker,
    ClassicalState,
    estimated_sha256_seconds,
)
from app.quantum.cipher import ROUNDS as CIPHER_ROUNDS
from app.quantum.cipher import permute
from app.quantum.encoder import EncodedPassword, decode_bitstring, encode_password
from app.quantum.estimator import estimate_circuit_metrics
from app.quantum.grover_engine import (
    GroverIterationResult,
    measure_at,
    run_grover_simulation,
)
from app.quantum.noise_models import (
    MAX_NOISY_QUBITS,
    NoiseProfile,
    noise_supported,
    select_simulation_method,
)
from app.schemas import (
    BasisStateSchema,
    CircuitMetricsSchema,
    ClassicalProgressSchema,
    CrackFrame,
    CrackRequest,
    HealthResponse,
    MeasureRequest,
    MeasureResponse,
)

load_dotenv()

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")
# Shared by the CORS middleware and the WebSocket handshake, which CORS does not cover.
ALLOWED_ORIGINS = [FRONTEND_URL, "http://localhost:3000", "http://127.0.0.1:3000"]
MAX_TOTAL_ITERATIONS = 400
MAX_CONCURRENT_SIMULATIONS = 2

# One thread per slot. Extra simulations wait for a thread, and a slot only frees
# once its thread has really finished, even if the request behind it is long gone.
_simulation_pool = ThreadPoolExecutor(
    max_workers=MAX_CONCURRENT_SIMULATIONS, thread_name_prefix="simulation"
)

app = FastAPI(title="Quantum Cracker API", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Return service status, Qiskit Aer version, and simulator limits."""
    return HealthResponse(
        status="ok",
        aer_version=getattr(qiskit_aer, "__version__", "unknown"),
        cpu_threads=os.cpu_count() or 1,
        cipher_rounds=CIPHER_ROUNDS,
        max_noisy_qubits=MAX_NOISY_QUBITS,
    )


def _chunk_size_for(num_qubits: int) -> int:
    """Iterations per simulator call, so the first frame arrives quickly.

    Each chunk costs roughly 2^n per gate, so wider registers get shorter
    chunks to keep the stream responsive.
    """
    if num_qubits <= 13:
        return 10
    return max(2, 10 - 2 * (num_qubits - 13))


def _effective_profile(req_profile: NoiseProfile, error_scale: float) -> NoiseProfile:
    """A zero error scale is noiseless, whatever profile was selected."""
    return NoiseProfile.IDEAL if error_scale <= 0.0 else req_profile


def _classical_schema(
    state: ClassicalState, encoded: EncodedPassword
) -> ClassicalProgressSchema:
    return ClassicalProgressSchema(
        queries_used=state.queries_used,
        current_key=state.current_key,
        current_digest=state.current_digest,
        found=state.found,
        found_at_query=state.found_at_query,
        total_keys=state.total_keys,
        percent_searched=state.percent_searched,
        expected_queries=state.expected_queries,
        keys_per_second=state.keys_per_second,
        estimated_sha256_seconds=estimated_sha256_seconds(
            encoded.full_num_qubits or encoded.num_qubits
        ),
    )


def _build_frame(
    iter_res: GroverIterationResult,
    encoded: EncodedPassword,
    digest: int,
    classical: ClassicalProgressSchema,
    simulation_method: str,
    is_final: bool,
    metrics: Optional[CircuitMetricsSchema],
) -> CrackFrame:
    return CrackFrame(
        iteration=iter_res.iteration,
        optimal_iteration=encoded.optimal_iterations,
        digest=digest,
        digest_bitstring=format(digest, f"0{encoded.num_qubits}b"),
        num_qubits=encoded.num_qubits,
        target_bitstring=encoded.target_bitstring,
        target_probability=iter_res.target_probability,
        quantum_queries=iter_res.iteration,
        top_states=[
            BasisStateSchema(
                bitstring=s.bitstring,
                decoded=decode_bitstring(s.bitstring, encoded.charset),
                probability=s.probability,
            )
            for s in iter_res.top_states
        ],
        classical_progress=classical,
        simulation_method=simulation_method,
        is_final=is_final,
        circuit_metrics=metrics,
    )


def _submit_simulation(func: Callable[..., Any], *args: Any) -> asyncio.Future[Any]:
    """Run ``func`` on a simulation slot, waiting for one if all are busy.

    Cancelling the future gives up a place in the queue, but cannot stop a thread that
    has started: set the cancel event passed to ``func`` for that.
    """
    future = asyncio.get_running_loop().run_in_executor(_simulation_pool, func, *args)
    # Nobody awaits an abandoned run, so mark its exception as seen here.
    future.add_done_callback(lambda f: f.cancelled() or f.exception())
    return future


async def _send_json(websocket: WebSocket, payload: dict[str, Any]) -> None:
    """Send one message, reporting a socket that is already closed as a disconnect."""
    try:
        await websocket.send_json(payload)
    except RuntimeError as exc:
        raise WebSocketDisconnect(code=1006) from exc


async def _handle_crack(websocket: WebSocket, raw_payload: dict[str, Any]) -> None:
    """Run one attack and stream a frame per Grover iteration."""
    req = CrackRequest.model_validate(raw_payload)
    encoded = encode_password(req.password, req.charset)

    profile = _effective_profile(req.noise_profile, req.error_scale)
    if profile != NoiseProfile.IDEAL:
        supported, reason = noise_supported(encoded.num_qubits, profile)
        if not supported:
            await _send_json(websocket, {"error": reason, "is_final": True})
            return

    # The referee hashes the secret, then forgets it as far as the engine is
    # concerned: only `digest` crosses into the quantum attacker.
    secret_index = int(encoded.target_bitstring, 2)
    digest = permute(secret_index, encoded.num_qubits)

    if req.max_iterations is not None:
        max_iters = req.max_iterations
    elif req.over_rotate:
        max_iters = min(MAX_TOTAL_ITERATIONS, max(12, 2 * encoded.optimal_iterations + 4))
    else:
        max_iters = encoded.optimal_iterations
    max_iters = min(max_iters, MAX_TOTAL_ITERATIONS)

    seed = req.classical_seed if req.classical_seed is not None else random.randrange(1 << 30)
    attacker = ClassicalAttacker(digest=digest, num_qubits=encoded.num_qubits, seed=seed)

    method, _ = select_simulation_method(encoded.num_qubits, profile)
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[list[GroverIterationResult]] = asyncio.Queue()

    def on_chunk(frames: list[GroverIterationResult]) -> None:
        # Called from the simulator thread.
        loop.call_soon_threadsafe(queue.put_nowait, frames)

    cancel = threading.Event()
    run_task = _submit_simulation(
        run_grover_simulation,
        digest,
        encoded.num_qubits,
        max_iters,
        profile,
        req.error_scale,
        8,
        _chunk_size_for(encoded.num_qubits),
        on_chunk,
        secret_index,  # referee-side scoring only
        cancel,
    )

    emitted = 0
    final_iter: Optional[GroverIterationResult] = None

    async def emit(
        iter_res: GroverIterationResult,
        is_final: bool,
        metrics: Optional[CircuitMetricsSchema],
    ) -> None:
        nonlocal emitted
        # The classical attacker is charged one real hash query per Grover
        # iteration, so both sides spend the same currency.
        classical = attacker.advance(1) if iter_res.iteration > 0 else attacker.state()
        await _send_json(
            websocket,
            _build_frame(
                iter_res,
                encoded,
                digest,
                _classical_schema(classical, encoded),
                method,
                is_final,
                metrics,
            ).model_dump()
        )
        emitted += 1
        if not is_final and req.playback_delay_ms > 0:
            await asyncio.sleep(req.playback_delay_ms / 1000.0)

    async def drain(batch: list[GroverIterationResult]) -> None:
        nonlocal final_iter
        for iter_res in batch:
            # Hold the last iteration back so it can carry the circuit metrics.
            if iter_res.iteration >= max_iters:
                final_iter = iter_res
            else:
                await emit(iter_res, False, None)

    try:
        while True:
            get_task = asyncio.ensure_future(queue.get())
            done, _ = await asyncio.wait(
                {get_task, run_task}, return_when=asyncio.FIRST_COMPLETED
            )
            if get_task in done:
                await drain(get_task.result())
                continue
            get_task.cancel()
            break

        result = await run_task
        while not queue.empty():
            await drain(queue.get_nowait())
    finally:
        # However this ends, the simulator must not outlive the request.
        cancel.set()
        run_task.cancel()
        get_task.cancel()

    # Fallback: if the engine streamed nothing, replay the completed run.
    if emitted == 0 and final_iter is None:
        await drain(list(result.iterations))

    metrics_raw = await asyncio.to_thread(
        estimate_circuit_metrics,
        result.single_step_circuit,
        encoded,
        result.simulation_wall_time_ms,
        result.oracle_queries,
    )
    metrics = CircuitMetricsSchema(
        num_qubits=metrics_raw.num_qubits,
        transpiled_depth=metrics_raw.transpiled_depth,
        two_qubit_gate_count=metrics_raw.two_qubit_gate_count,
        estimated_physical_qubits_surface_code=metrics_raw.estimated_physical_qubits_surface_code,
        simulation_wall_time_ms=metrics_raw.simulation_wall_time_ms,
        simulation_method=result.simulation_method,
        raw_depth=metrics_raw.raw_depth,
        raw_gate_counts=metrics_raw.raw_gate_counts,
        transpiled_gate_counts=metrics_raw.transpiled_gate_counts,
        circuit_qasm=metrics_raw.circuit_qasm,
        sha256_logical_qubits_log2=metrics_raw.sha256_logical_qubits_log2,
        sha256_attack_depth_log2_cycles=metrics_raw.sha256_attack_depth_log2_cycles,
        sha256_queries_log2=metrics_raw.sha256_queries_log2,
        sha256_citation=metrics_raw.sha256_citation,
        is_extrapolated=metrics_raw.is_extrapolated,
        full_num_qubits=metrics_raw.full_num_qubits,
        extrapolated_log10_optimal_iterations=metrics_raw.extrapolated_log10_optimal_iterations,
        extrapolated_log10_circuit_depth=metrics_raw.extrapolated_log10_circuit_depth,
        extrapolated_log10_wall_seconds=metrics_raw.extrapolated_log10_wall_seconds,
    )

    if final_iter is None and result.iterations:
        final_iter = result.iterations[-1]
    if final_iter is not None:
        await emit(final_iter, True, metrics)


async def _handle_measure(websocket: WebSocket, raw_payload: dict[str, Any]) -> None:
    """Really measure the register at a chosen iteration and report the collapse."""
    req = MeasureRequest.model_validate(raw_payload)
    encoded = encode_password(req.password, req.charset)

    profile = _effective_profile(req.noise_profile, req.error_scale)
    if profile != NoiseProfile.IDEAL:
        supported, reason = noise_supported(encoded.num_qubits, profile)
        if not supported:
            await _send_json(websocket, {"error": reason, "is_final": True})
            return

    secret_index = int(encoded.target_bitstring, 2)
    digest = permute(secret_index, encoded.num_qubits)

    cancel = threading.Event()
    try:
        outcomes = await _submit_simulation(
            measure_at,
            digest,
            encoded.num_qubits,
            min(req.iteration, MAX_TOTAL_ITERATIONS),
            profile,
            req.error_scale,
            req.shots,
            cancel,
        )
    finally:
        cancel.set()
    hits = sum(1 for o in outcomes if o == encoded.target_bitstring)
    sampled = outcomes[0]
    counts = Counter(outcomes)

    await _send_json(
        websocket,
        MeasureResponse(
            iteration=req.iteration,
            optimal_iteration=encoded.optimal_iterations,
            shots=req.shots,
            outcomes=outcomes[:64],
            # Keep the chart readable when a noisy run scatters across many states.
            counts=dict(counts.most_common(32)),
            sampled_bitstring=sampled,
            sampled_decoded=decode_bitstring(sampled, encoded.charset),
            target_bitstring=encoded.target_bitstring,
            success=sampled == encoded.target_bitstring,
            success_rate=hits / max(1, len(outcomes)),
            over_rotated=req.iteration > encoded.optimal_iterations,
            noise_profile=profile,
            error_scale=req.error_scale,
        ).model_dump()
    )


async def _read_messages(websocket: WebSocket, messages: asyncio.Queue[Any]) -> None:
    """Queue incoming messages, returning as soon as the client disconnects."""
    while True:
        message = await websocket.receive()
        if message["type"] == "websocket.disconnect":
            return
        messages.put_nowait(message)


async def _serve_requests(websocket: WebSocket, messages: asyncio.Queue[Any]) -> None:
    """Handle queued requests one at a time, in the order they arrived."""
    while True:
        raw_payload = json.loads((await messages.get())["text"])
        try:
            if raw_payload.get("action") == "measure":
                await _handle_measure(websocket, raw_payload)
            else:
                await _handle_crack(websocket, raw_payload)
        except (ValidationError, ValueError) as exc:
            await _send_json(websocket, {"error": str(exc), "is_final": True})


@app.websocket("/ws/crack")
async def ws_crack(websocket: WebSocket) -> None:
    """Accept attack and measurement requests on one socket."""
    # Browsers always send Origin and let any site open a WebSocket, so the server has
    # to refuse foreign ones. Only non-browser clients omit the header.
    origin = websocket.headers.get("origin")
    if origin is not None and origin not in ALLOWED_ORIGINS:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    messages: asyncio.Queue[Any] = asyncio.Queue()
    # A disconnect is only visible to a pending receive(), so keep one pending while
    # requests run. Whichever task ends first takes the other down with it.
    tasks = [
        asyncio.create_task(_read_messages(websocket, messages)),
        asyncio.create_task(_serve_requests(websocket, messages)),
    ]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in tasks:
            task.cancel()
        outcomes = await asyncio.gather(*tasks, return_exceptions=True)
    for outcome in outcomes:
        if isinstance(outcome, Exception) and not isinstance(outcome, WebSocketDisconnect):
            raise outcome
