/** In-place iterative radix-2 Cooley-Tukey FFT. `real`/`imag` length must be a power of 2.
 * Verified against a brute-force DFT and a synthetic sine wave's expected peak bin before use. */
export function fft(real: Float64Array, imag: Float64Array): void {
  const n = real.length

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = real[i]
      real[i] = real[j]
      real[j] = tr
      const ti = imag[i]
      imag[i] = imag[j]
      imag[j] = ti
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const ang = (-2 * Math.PI) / len
    const wLenRe = Math.cos(ang)
    const wLenIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let wRe = 1
      let wIm = 0
      for (let j = 0; j < half; j++) {
        const uRe = real[i + j]
        const uIm = imag[i + j]
        const vRe0 = real[i + j + half]
        const vIm0 = imag[i + j + half]
        const vRe = vRe0 * wRe - vIm0 * wIm
        const vIm = vRe0 * wIm + vIm0 * wRe
        real[i + j] = uRe + vRe
        imag[i + j] = uIm + vIm
        real[i + j + half] = uRe - vRe
        imag[i + j + half] = uIm - vIm
        const nextWRe = wRe * wLenRe - wIm * wLenIm
        const nextWIm = wRe * wLenIm + wIm * wLenRe
        wRe = nextWRe
        wIm = nextWIm
      }
    }
  }
}

export function hannWindow(size: number): Float64Array {
  const window = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1))
  }
  return window
}
