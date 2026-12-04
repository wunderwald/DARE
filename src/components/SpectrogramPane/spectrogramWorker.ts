import { fft, hannWindow } from './fft'

/** Below this, magnitude is clamped rather than let the dB scale run to -Infinity on
 * near-silent bins — keeps a fixed, predictable noise floor for color normalization. */
const FLOOR_DB = -100

export interface SpectrogramComputeRequest {
  type: 'compute'
  /** Transferred (not copied) — the caller owns a fresh mono buffer it doesn't need back. */
  mono: Float32Array
  sampleRate: number
  fftSize: number
  hopSize: number
}

export interface SpectrogramComputeResult {
  type: 'result'
  /** Frame-major dB magnitudes: magnitudes[frame * numBins + bin]. Transferred back. */
  magnitudes: Float32Array
  numFrames: number
  numBins: number
  minDb: number
  maxDb: number
}

export interface SpectrogramComputeError {
  type: 'error'
  message: string
}

export type SpectrogramWorkerResponse = SpectrogramComputeResult | SpectrogramComputeError

// The project's tsconfig uses the "DOM" lib (for the main app code sharing this project
// reference), which doesn't include DedicatedWorkerGlobalScope and can't be mixed with the
// "WebWorker" lib (they declare conflicting globals). This module-scoped `self` declaration
// shadows the ambient DOM one within this file only, typed for exactly what's used below.
declare const self: {
  onmessage: ((event: MessageEvent<SpectrogramComputeRequest>) => void) | null
  postMessage: (message: SpectrogramWorkerResponse, transfer?: Transferable[]) => void
}

self.onmessage = (event: MessageEvent<SpectrogramComputeRequest>) => {
  // sampleRate isn't needed for the FFT itself — only the component's mel-scale render
  // step needs it, and it already has it directly from the store — but it's still part
  // of the request shape since it's meaningful context for what's being computed.
  const { mono, fftSize, hopSize } = event.data

  try {
    const numBins = fftSize / 2
    const numFrames = Math.max(1, Math.floor((mono.length - fftSize) / hopSize) + 1)
    const magnitudes = new Float32Array(numFrames * numBins)
    const window = hannWindow(fftSize)
    const real = new Float64Array(fftSize)
    const imag = new Float64Array(fftSize)

    let minDb = Infinity
    let maxDb = -Infinity

    for (let frame = 0; frame < numFrames; frame++) {
      const offset = frame * hopSize
      for (let i = 0; i < fftSize; i++) {
        real[i] = mono[offset + i] * window[i]
        imag[i] = 0
      }
      fft(real, imag)

      const base = frame * numBins
      for (let bin = 0; bin < numBins; bin++) {
        const re = real[bin]
        const im = imag[bin]
        const magnitude = Math.sqrt(re * re + im * im)
        const db = Math.max(20 * Math.log10(Math.max(magnitude, 1e-8)), FLOOR_DB)
        magnitudes[base + bin] = db
        if (db > maxDb) maxDb = db
        if (db < minDb) minDb = db
      }
    }

    const result: SpectrogramComputeResult = { type: 'result', magnitudes, numFrames, numBins, minDb, maxDb }
    self.postMessage(result, [magnitudes.buffer])
  } catch (error) {
    const response: SpectrogramComputeError = {
      type: 'error',
      message: error instanceof Error ? error.message : 'Failed to compute spectrogram',
    }
    self.postMessage(response)
  }
}
