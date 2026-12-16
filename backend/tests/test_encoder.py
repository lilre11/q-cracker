"""Unit tests for password-to-qubit encoding and decoding."""

import pytest

from app.quantum.encoder import CharsetMode, decode_bitstring, encode_password


def test_pin_encoding_12_qubits():
    enc = encode_password("427", CharsetMode.PIN)
    assert enc.num_qubits == 12
    assert enc.search_space_size == 4096
    assert enc.optimal_iterations == 50
    assert enc.target_bitstring == "010000100111"
    assert enc.is_extrapolated is False
    assert decode_bitstring(enc.target_bitstring, CharsetMode.PIN) == "427"


def test_pin_truncates_beyond_4_digits():
    enc = encode_password("123456", CharsetMode.PIN)
    assert enc.num_qubits == 16
    assert enc.normalized_password == "1234"
    assert enc.is_extrapolated is True
    assert enc.full_num_qubits == 24


def test_alphanum_lower_encoding():
    enc = encode_password("cat", CharsetMode.ALPHANUM_LOWER)
    assert enc.num_qubits == 15
    assert enc.search_space_size == 32768
    assert enc.optimal_iterations == 25 * 5 + 17  # floor(pi/4 * sqrt(32768)) = 142
    assert decode_bitstring(enc.target_bitstring, CharsetMode.ALPHANUM_LOWER) == "cat"


def test_alphanum_lower_rejects_invalid_chars():
    with pytest.raises(ValueError, match="ALPHANUM_LOWER"):
        encode_password("ca9", CharsetMode.ALPHANUM_LOWER)


def test_full_ascii_extrapolated():
    enc = encode_password("Secr3t!", CharsetMode.FULL_ASCII_EXTRAPOLATED)
    assert enc.num_qubits == 16
    assert enc.normalized_password == "Se"
    assert enc.full_num_qubits == 56
    assert enc.is_extrapolated is True
    assert decode_bitstring(enc.target_bitstring, CharsetMode.FULL_ASCII_EXTRAPOLATED) == "Se"


def test_empty_password_rejected():
    with pytest.raises(ValueError, match="empty"):
        encode_password("", CharsetMode.PIN)
