from typing import List

import numpy as np


def apply_dft_idft(bits: List[int]) -> List[int]:
    """Apply DFT then IDFT over mapped bits and quantize back to {0,1}.

    0 -> -1, 1 -> +1 mapping.
    """
    if not bits:
        return []

    arr = np.array([-1.0 if b == 0 else 1.0 for b in bits], dtype=float)
    freq = np.fft.fft(arr)
    time_domain = np.fft.ifft(freq).real

    processed_bits = [1 if v >= 0 else 0 for v in time_domain]
    return processed_bits
