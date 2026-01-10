import os
from typing import List, Tuple

import numpy as np


def generate_random_bits(n: int) -> List[int]:
    return [os.urandom(1)[0] & 1 for _ in range(n)]


def generate_random_bases(n: int) -> List[int]:
    # 0: rectilinear (+), 1: diagonal (×)
    return [os.urandom(1)[0] & 1 for _ in range(n)]


def sift_key(a_bits: List[int], a_bases: List[int], b_bits: List[int], b_bases: List[int]) -> Tuple[List[int], List[int]]:
    indices = [i for i in range(len(a_bits)) if a_bases[i] == b_bases[i]]
    a_key = [a_bits[i] for i in indices]
    b_key = [b_bits[i] for i in indices]
    return a_key, b_key


def compute_qber(
    a_key: List[int], b_key: List[int], test_ratio: float = 0.2
) -> Tuple[float, List[int], List[int], int, int]:
    n = len(a_key)
    if n == 0:
        return 1.0, [], []

    test_len = max(1, int(n * test_ratio))
    if test_len >= n:
        test_len = n - 1
    indices = np.random.permutation(n).tolist()
    test_indices = indices[:test_len]
    keep_indices = indices[test_len:]

    errors = sum(1 for i in test_indices if a_key[i] != b_key[i])
    qber = errors / test_len if test_len > 0 else 1.0

    a_remain = [a_key[i] for i in keep_indices]
    b_remain = [b_key[i] for i in keep_indices]
    return qber, a_remain, b_remain, len(a_key), len(a_remain)


def run_bb84_key_exchange(
    n_bits: int = 512, qber_threshold: float = 0.11, test_ratio: float = 0.2
) -> Tuple[bool, List[int], float, int, int]:
    """Simulate BB84 and return (success, shared_key_bits, qber, raw_len, sifted_len).

    If QBER exceeds threshold, success is False and key is empty.
    """
    a_bits = generate_random_bits(n_bits)
    a_bases = generate_random_bases(n_bits)

    b_bases = generate_random_bases(n_bits)
    # Ideal measurement (no physical noise) then later we simulate eavesdropper by QBER
    b_bits = a_bits[:]  # in same bases this would match; mismatches handled by sifting

    a_key_raw, b_key_raw = sift_key(a_bits, a_bases, b_bits, b_bases)

    qber, a_key_sifted, b_key_sifted, raw_len, sifted_len = compute_qber(
        a_key_raw, b_key_raw, test_ratio=test_ratio
    )
    if qber > qber_threshold:
        return False, [], qber, raw_len, sifted_len

    # For now we assume perfect channel after sifting+test; reconciliation will handle small errors.
    # We return Alice's key as reference; reconciliation module will align Bob.
    return True, a_key_sifted, qber, raw_len, sifted_len
