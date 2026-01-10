import hashlib
from typing import List


def bits_to_bytes(bits: List[int]) -> bytes:
    if not bits:
        return b""

    padding = (-len(bits)) % 8
    bits = bits + [0] * padding
    byts = bytearray()
    for i in range(0, len(bits), 8):
        val = 0
        for b in bits[i : i + 8]:
            val = (val << 1) | (b & 1)
        byts.append(val)
    return bytes(byts)


def derive_final_key(processed_bits: List[int], length_bytes: int = 32) -> bytes:
    """Hash processed bits with SHA-256 and return key of desired length.

    length_bytes: 16 for AES-128, 32 for AES-256, etc.
    """
    raw = bits_to_bytes(processed_bits)
    digest = hashlib.sha256(raw).digest()
    if length_bytes <= len(digest):
        return digest[:length_bytes]
    # If longer needed, extend using simple repetition (demo only).
    extended = (digest * ((length_bytes // len(digest)) + 1))[:length_bytes]
    return extended
