import { useCallback, useEffect, useRef, useState } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import { useAudioAnalysisStore } from '../../store/audioAnalysisStore'
import { useScrubOverlay } from '../../hooks/useScrubOverlay'
import { ROSEUS_COLORMAP } from './roseusColormap'
import type {
  SpectrogramComputeRequest,
  SpectrogramComputeResult,
  SpectrogramWorkerResponse,
} from './spectrogramWorker'
import './SpectrogramPane.css'

// 50% overlap: fine enough time resolution for an RX-style view without doubling the
// (already substantial, ~2s on an 800s file) one-time compute cost that 75% overlap would.
const FFT_SIZE = 1024
const HOP_SIZE = 512
/** Fixed noise floor for color normalization — see spectrogramWorker's FLOOR_DB comment. */
const MIN_DB = -100
/** Avoids log(0) when converting the very bottom of the mel scale back to Hz. */
const MEL_FLOOR_HZ = 20

type ComputeStatus = 'idle' | 'computing' | 'ready' | 'error'

interface SpectrogramData {
  magnitudes: Float32Array
  numFrames: number
  numBins: number
  maxDb: number
  sampleRate: number
}

function melFromHz(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700)
}

function hzFromMel(mel: number): number {
  return 700 * (10 ** (mel / 2595) - 1)
}

/** Averages multi-channel PCM down to mono. Always returns a fresh, independently-owned
 * buffer (even for already-mono input) — the caller transfers it into the worker, which
 * would otherwise detach the shared `channelData` array still used elsewhere (Oscillogram). */
function mixToMono(channelData: Float32Array[]): Float32Array {
  if (channelData.length === 1) return channelData[0].slice()

  const length = channelData[0].length
  const mono = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    let sum = 0
    for (const channel of channelData) sum += channel[i]
    mono[i] = sum / channelData.length
  }
  return mono
}

/**
 * Renders the cached FFT magnitude data to the canvas at its current pixel size. This is
 * the only per-resize cost now — no FFT recompute — so it can run synchronously on every
 * resize: ~1-10ms even at large, high-DPI pane sizes (measured against real data before
 * this replaced the old approach, where a height change forced a multi-second full rebuild).
 */
function renderSpectrogram(ctx: CanvasRenderingContext2D, data: SpectrogramData, width: number, height: number) {
  const { magnitudes, numFrames, numBins, maxDb, sampleRate } = data
  const nyquist = sampleRate / 2
  const melMin = melFromHz(MEL_FLOOR_HZ)
  const melMax = melFromHz(nyquist)

  // Row -> frequency bin (top = highest frequency) and column -> time frame, precomputed
  // once per render so the pixel loop below is just array lookups, not per-pixel math.
  const rowToBin = new Int32Array(height)
  for (let row = 0; row < height; row++) {
    const t = height <= 1 ? 0 : row / (height - 1)
    const mel = melMax - t * (melMax - melMin)
    const hz = hzFromMel(mel)
    const bin = Math.round((hz / nyquist) * (numBins - 1))
    rowToBin[row] = Math.min(numBins - 1, Math.max(0, bin))
  }

  const colToFrame = new Int32Array(width)
  for (let col = 0; col < width; col++) {
    const t = width <= 1 ? 0 : col / (width - 1)
    const frame = Math.round(t * (numFrames - 1))
    colToFrame[col] = Math.min(numFrames - 1, Math.max(0, frame))
  }

  const imageData = ctx.createImageData(width, height)
  const pixels = imageData.data
  const range = maxDb - MIN_DB || 1

  for (let row = 0; row < height; row++) {
    const bin = rowToBin[row]
    const rowOffset = row * width * 4
    for (let col = 0; col < width; col++) {
      const frame = colToFrame[col]
      const db = magnitudes[frame * numBins + bin]
      const norm = Math.min(1, Math.max(0, (db - MIN_DB) / range))
      const lutIndex = Math.min(255, Math.floor(norm * 255)) * 3
      const pixelOffset = rowOffset + col * 4
      pixels[pixelOffset] = ROSEUS_COLORMAP[lutIndex]
      pixels[pixelOffset + 1] = ROSEUS_COLORMAP[lutIndex + 1]
      pixels[pixelOffset + 2] = ROSEUS_COLORMAP[lutIndex + 2]
      pixels[pixelOffset + 3] = 255
    }
  }

  ctx.putImageData(imageData, 0, 0)
}

export function SpectrogramPane() {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dataRef = useRef<SpectrogramData | null>(null)

  // Only ever set from the worker lifecycle below ('computing' when it starts, 'ready'/
  // 'error' from its async callbacks) — never for "no audio yet", which is instead derived
  // below as `displayStatus`, so switching to a video with no audio track doesn't need an
  // effect-driven reset (React's guidance: derive during render where possible).
  const [computeStatus, setComputeStatus] = useState<'computing' | 'ready' | 'error'>('computing')

  const status = useAudioAnalysisStore((state) => state.status)
  const errorMessage = useAudioAnalysisStore((state) => state.errorMessage)
  const channelData = useAudioAnalysisStore((state) => state.channelData)
  const audioDuration = useAudioAnalysisStore((state) => state.duration)
  const sampleRate = useAudioAnalysisStore((state) => state.sampleRate)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)

  const hasAudio = !!channelData && audioDuration > 0 && sampleRate > 0
  const displayStatus: ComputeStatus = hasAudio ? computeStatus : 'idle'

  // Resets to 'computing' the moment a new audio buffer shows up, during render (comparing
  // against the channelData this status was last set for) rather than in the effect below
  // — so swapping videos can't flash the previous one's stale 'ready'/'error' even briefly.
  const [computeStatusForData, setComputeStatusForData] = useState(channelData)
  if (computeStatusForData !== channelData) {
    setComputeStatusForData(channelData)
    setComputeStatus('computing')
  }

  const duration = videoDuration > 0 ? videoDuration : audioDuration
  const { onPointerDown, onPointerMove, onPointerUp } = useScrubOverlay(containerRef, duration)

  const render = useCallback(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    const data = dataRef.current
    if (!container || !canvas || !data) return

    const width = container.clientWidth
    const height = container.clientHeight
    if (width <= 0 || height <= 0) return

    const dpr = window.devicePixelRatio || 1
    const pixelWidth = Math.max(1, Math.round(width * dpr))
    const pixelHeight = Math.max(1, Math.round(height * dpr))
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    renderSpectrogram(ctx, data, pixelWidth, pixelHeight)
  }, [])

  // Computes the spectrogram once per audio load, in a worker so it never blocks the UI.
  // A new video arriving before the previous compute finishes terminates the stale worker
  // (effect cleanup) so its result can't land after a newer one already has.
  useEffect(() => {
    dataRef.current = null
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d')
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height)
    }

    if (!channelData || audioDuration <= 0 || sampleRate <= 0) return

    const worker = new Worker(new URL('./spectrogramWorker.ts', import.meta.url), { type: 'module' })

    worker.onmessage = (event: MessageEvent<SpectrogramWorkerResponse>) => {
      if (event.data.type === 'result') {
        const result: SpectrogramComputeResult = event.data
        dataRef.current = {
          magnitudes: result.magnitudes,
          numFrames: result.numFrames,
          numBins: result.numBins,
          maxDb: result.maxDb,
          sampleRate,
        }
        setComputeStatus('ready')
        render()
      } else {
        setComputeStatus('error')
      }
    }
    worker.onerror = () => setComputeStatus('error')

    const mono = mixToMono(channelData)
    const request: SpectrogramComputeRequest = { type: 'compute', mono, sampleRate, fftSize: FFT_SIZE, hopSize: HOP_SIZE }
    worker.postMessage(request, [mono.buffer])

    return () => {
      worker.terminate()
    }
  }, [channelData, audioDuration, sampleRate, render])

  // Redrawing from cached data is cheap enough to just do on every resize (rAF-coalesced
  // so a rapid drag doesn't queue up more than one redraw per frame), no debounce needed.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let rafId: number | null = null
    const scheduleRender = () => {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        render()
      })
    }

    const resizeObserver = new ResizeObserver(scheduleRender)
    resizeObserver.observe(container)
    return () => {
      resizeObserver.disconnect()
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [render])

  const playheadLeft = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className="spectrogram-pane">
      {status === 'ready' ? (
        <div className="spectrogram-pane__stage">
          <div
            ref={containerRef}
            className="spectrogram-pane__canvas-host"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          >
            <canvas ref={canvasRef} className="spectrogram-pane__canvas" />
          </div>
          {displayStatus === 'computing' && (
            <div className="spectrogram-pane__computing">Computing spectrogram…</div>
          )}
          {displayStatus === 'error' && (
            <div className="spectrogram-pane__computing">Failed to compute spectrogram</div>
          )}
          <div className="spectrogram-pane__playhead" style={{ left: `${playheadLeft}%` }} />
        </div>
      ) : (
        <div className="spectrogram-pane__placeholder">
          {status === 'decoding'
            ? 'Decoding audio…'
            : status === 'error'
              ? (errorMessage ?? 'Failed to decode audio')
              : 'Open a video to see its spectrogram'}
        </div>
      )}
    </div>
  )
}
