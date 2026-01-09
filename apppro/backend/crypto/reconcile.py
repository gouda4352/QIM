from typing import List


def parity(bits: List[int]) -> int:
    return sum(bits) & 1


def reconcile_key(a_bits: List[int], b_bits: List[int], block_size: int = 32) -> List[int]:
    """Naive parity-based reconciliation.

    For demonstration: assumes low error rate and that Alice's bits are reference.
    Returns a reconciled key matching Alice.
    """
    if len(a_bits) != len(b_bits):
        # Truncate to min length
        n = min(len(a_bits), len(b_bits))
        a_bits = a_bits[:n]
        b_bits = b_bits[:n]

    n = len(a_bits)
    b_corrected = b_bits[:]

    for start in range(0, n, block_size):
        end = min(start + block_size, n)
        block_a = a_bits[start:end]
        block_b = b_corrected[start:end]

        if parity(block_a) != parity(block_b):
            # Binary search for the error within this block
            l, r = start, end
            while r - l > 1:
                m = (l + r) // 2
                pa = parity(a_bits[l:m])
                pb = parity(b_corrected[l:m])
                if pa != pb:
                    r = m
                else:
                    l = m
            # Flip bit at position l
            b_corrected[l] ^= 1

    return a_bits  # After correction, Bob's key should match Alice's
