import { useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import SpectrogramPlugin from 'wavesurfer.js/plugins/spectrogram'
import { usePlaybackStore } from '../../store/playbackStore'
import { useAudioAnalysisStore } from '../../store/audioAnalysisStore'
import { useScrubOverlay } from '../../hooks/useScrubOverlay'
import './SpectrogramPane.css'

/** The plugin doesn't expose its canvas, so we find it the same way devtools would. */
function findSpectrogramCanvas(container: HTMLElement): HTMLCanvasElement | null {
  const shadow = container.children[0]?.shadowRoot
  if (!shadow) return null
  const candidates = Array.from(shadow.querySelectorAll('canvas')).filter(
    (canvas) => canvas.width > 100 && canvas.height > 0,
  )
  return candidates[candidates.length - 1] ?? null
}

export function SpectrogramPane() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null)

  const status = useAudioAnalysisStore((state) => state.status)
  const errorMessage = useAudioAnalysisStore((state) => state.errorMessage)
  const channelData = useAudioAnalysisStore((state) => state.channelData)
  const audioDuration = useAudioAnalysisStore((state) => state.duration)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)

  const duration = videoDuration > 0 ? videoDuration : audioDuration
  const { onPointerDown, onPointerMove, onPointerUp } = useScrubOverlay(containerRef, duration)

  // Renders once decoded PCM is available. The FFT itself runs in a Web
  // Worker (useWebWorker below), so building the spectrogram never blocks
  // the UI. `backend: 'WebAudio'` gives wavesurfer a real, settable
  // duration for its internal (otherwise source-less) player, since we
  // feed it decoded samples directly rather than a media URL.
  useEffect(() => {
    const container = containerRef.current
    if (!container || !channelData || audioDuration <= 0) return

    const wavesurfer = WaveSurfer.create({
      container,
      backend: 'WebAudio',
      height: 0,
      peaks: channelData,
      duration: audioDuration,
      interact: false,
      normalize: true,
    })

    // Width changes are already handled for free: wavesurfer watches its
    // own container with a (debounced) ResizeObserver and redraws on any
    // change, and the plugin resamples its cached FFT frequencies to the
    // new width rather than recomputing them. Height isn't covered by
    // that — the plugin's canvas height is fixed at creation — so we
    // rebuild the plugin ourselves when height changes. That does force a
    // fresh FFT pass (a new plugin instance has no cache, and it takes a
    // couple of seconds on a long file), but it always runs in the worker,
    // and the observer below is debounced so a pane being actively dragged
    // only triggers one rebuild once it settles, not once per resize frame.
    let currentPlugin: SpectrogramPlugin | null = null
    let debounceId: number | undefined
    let lastObservedHeight = 0
    // Separate from lastObservedHeight: the height actually last built at,
    // so a debounced check can tell "genuinely resized" apart from
    // "settled back to what's already rendered".
    let builtHeight = 0

    const buildSpectrogram = (height: number, isRebuild: boolean) => {
      // Rebuilding tears down the old canvas before the new one has
      // anything to draw. Rather than flash to black for the couple of
      // seconds the worker needs, freeze the outgoing render as a blurred,
      // stretched-to-fit placeholder and swap it out once the new one is
      // actually ready.
      if (isRebuild) {
        const outgoingCanvas = findSpectrogramCanvas(container)
        if (outgoingCanvas) {
          try {
            setSnapshotUrl(outgoingCanvas.toDataURL())
          } catch {
            // Ignore (e.g. an unexpectedly tainted canvas) — worst case we fall back to a blank stage.
          }
        }
      }

      if (currentPlugin) wavesurfer.unregisterPlugin(currentPlugin)
      const plugin = SpectrogramPlugin.create({
        height,
        scale: 'mel',
        colorMap: 'roseus',
        useWebWorker: true,
        labels: true,
        labelsBackground: 'rgba(0, 0, 0, 0.55)',
        labelsColor: '#c8c8c8',
      })
      plugin.once('ready', () => setSnapshotUrl(null))
      plugin.once('error', () => setSnapshotUrl(null))
      wavesurfer.registerPlugin(plugin)
      currentPlugin = plugin
      builtHeight = height
    }

    lastObservedHeight = container.clientHeight || 300
    buildSpectrogram(lastObservedHeight, false)

    // Dockview's default 'onlyWhenVisible' panel renderer detaches an
    // inactive tab's DOM from the document, which reports a bogus 0-height
    // resize on hide and the real height again on reveal — neither is an
    // actual resize. Ignore collapsed-to-zero observations outright, and
    // once the debounce settles, skip the rebuild if the height matches
    // what's already built (covers the "reveal" bounce landing back on the
    // same height, and any drag that ends up back where it started).
    const resizeObserver = new ResizeObserver(([entry]) => {
      const height = Math.round(entry.contentRect.height)
      if (height <= 0) return
      if (Math.abs(height - lastObservedHeight) < 2) return
      lastObservedHeight = height
      window.clearTimeout(debounceId)
      debounceId = window.setTimeout(() => {
        if (Math.abs(height - builtHeight) < 2) return
        buildSpectrogram(height, true)
      }, 250)
    })
    resizeObserver.observe(container)

    return () => {
      window.clearTimeout(debounceId)
      resizeObserver.disconnect()
      wavesurfer.destroy()
      setSnapshotUrl(null)
    }
  }, [channelData, audioDuration])

  const playheadLeft = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className="spectrogram-pane">
      {status === 'ready' ? (
        <div className="spectrogram-pane__stage">
          {snapshotUrl && (
            <img
              src={snapshotUrl}
              alt=""
              aria-hidden="true"
              className="spectrogram-pane__snapshot"
            />
          )}
          <div
            ref={containerRef}
            className="spectrogram-pane__canvas-host"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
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
