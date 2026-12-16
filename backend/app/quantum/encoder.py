"""Password-to-qubit encoding and bitstring decoding for Grover's search."""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import Enum


class CharsetMode(str, Enum):
    """Supported password encoding modes."""

    PIN = "PIN"
    ALPHANUM_LOWER = "ALPHANUM_LOWER"
    FULL_ASCII_EXTRAPOLATED = "FULL_ASCII_EXTRAPOLATED"


_ALPHANUM_ALPHABET = "abcdefghijklmnopqrstuvwxyz012345"
_ALPHANUM_INDEX = {ch: idx for idx, ch in enumerate(_ALPHANUM_ALPHABET)}


@dataclass(frozen=True)
class EncodedPassword:
    """Result of encoding a password into an n-qubit Grover target bitstring."""

    target_bitstring: str
    num_qubits: int
    search_space_size: int
    optimal_iterations: int
    charset: CharsetMode
    normalized_password: str
    full_num_qubits: int
    is_extrapolated: bool


def encode_password(password: str, charset: CharsetMode | str) -> EncodedPassword:
    """Encode a password string into a 4..16 qubit target bitstring.

    Args:
        password: Non-empty target password string.
        charset: Character set mode controlling bits-per-character encoding.

    Returns:
        EncodedPassword with bitstring, qubit count, search space, and optimal k.

    Raises:
        ValueError: If password is empty or contains invalid characters for mode.
    """
    if not password:
        raise ValueError("Password must not be empty.")

    mode = CharsetMode(charset)

    if mode == CharsetMode.PIN:
        if not all("0" <= ch <= "9" for ch in password):
            raise ValueError("PIN mode only accepts digits 0-9.")
        normalized = password[:4]
        bits = "".join(f"{int(ch):04b}" for ch in normalized)
        full_num_qubits = len(password) * 4
        is_extrapolated = len(password) > 4
    elif mode == CharsetMode.ALPHANUM_LOWER:
        lowered = password.lower()
        invalid = [ch for ch in lowered if ch not in _ALPHANUM_INDEX]
        if invalid:
            raise ValueError(
                f"ALPHANUM_LOWER mode only accepts a-z and 0-5 (invalid: {''.join(invalid)!r})."
            )
        normalized = lowered[:3]
        bits = "".join(f"{_ALPHANUM_INDEX[ch]:05b}" for ch in normalized)
        full_num_qubits = len(lowered) * 5
        is_extrapolated = len(lowered) > 3
    elif mode == CharsetMode.FULL_ASCII_EXTRAPOLATED:
        try:
            raw_bytes = password.encode("ascii")
        except UnicodeEncodeError as exc:
            raise ValueError("FULL_ASCII_EXTRAPOLATED mode only accepts 7-bit ASCII characters.") from exc
        normalized = password[:2]
        sim_bytes = raw_bytes[:2]
        bits = "".join(f"{byte:08b}" for byte in sim_bytes)
        full_num_qubits = len(raw_bytes) * 8
        is_extrapolated = len(raw_bytes) > 2
    else:
        raise ValueError(f"Unsupported charset mode: {charset}")

    num_qubits = len(bits)
    if not (4 <= num_qubits <= 16):
        raise ValueError(f"Encoded qubit count {num_qubits} outside supported [4, 16] range.")

    search_space_size = 1 << num_qubits
    optimal_iterations = max(1, math.floor((math.pi / 4.0) * math.sqrt(search_space_size)))

    return EncodedPassword(
        target_bitstring=bits,
        num_qubits=num_qubits,
        search_space_size=search_space_size,
        optimal_iterations=optimal_iterations,
        charset=mode,
        normalized_password=normalized,
        full_num_qubits=full_num_qubits,
        is_extrapolated=is_extrapolated,
    )


def decode_bitstring(bitstring: str, charset: CharsetMode | str) -> str:
    """Decode a measured/simulated bitstring back to a human-readable string."""
    mode = CharsetMode(charset)

    if mode == CharsetMode.PIN:
        chars = []
        for i in range(0, len(bitstring), 4):
            chunk = bitstring[i : i + 4]
            if len(chunk) < 4:
                break
            val = int(chunk, 2)
            chars.append(str(val) if val <= 9 else "?")
        return "".join(chars)

    if mode == CharsetMode.ALPHANUM_LOWER:
        chars = []
        for i in range(0, len(bitstring), 5):
            chunk = bitstring[i : i + 5]
            if len(chunk) < 5:
                break
            val = int(chunk, 2)
            chars.append(_ALPHANUM_ALPHABET[val])
        return "".join(chars)

    if mode == CharsetMode.FULL_ASCII_EXTRAPOLATED:
        chars = []
        for i in range(0, len(bitstring), 8):
            chunk = bitstring[i : i + 8]
            if len(chunk) < 8:
                break
            val = int(chunk, 2)
            chars.append(chr(val) if 32 <= val <= 126 else ".")
        return "".join(chars)

    return bitstring
