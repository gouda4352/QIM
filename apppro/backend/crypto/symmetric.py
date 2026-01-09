import os
from typing import Tuple

from Crypto.Cipher import AES


def encrypt_message(key: bytes, plaintext: bytes) -> Tuple[bytes, bytes, bytes]:
    """Encrypt using AES-GCM.

    Returns (nonce, ciphertext, tag).
    """
    nonce = os.urandom(12)
    cipher = AES.new(key, AES.MODE_GCM, nonce=nonce)
    ciphertext, tag = cipher.encrypt_and_digest(plaintext)
    return nonce, ciphertext, tag


def decrypt_message(key: bytes, nonce: bytes, ciphertext: bytes, tag: bytes) -> bytes:
    cipher = AES.new(key, AES.MODE_GCM, nonce=nonce)
    return cipher.decrypt_and_verify(ciphertext, tag)
