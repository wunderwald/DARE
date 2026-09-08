import { useEffect, useRef } from 'react'
import WaveSurfer from 'wavesurfer.js'
import SpectrogramPlugin from 'wavesurfer.js/plugins/spectrogram'
import { usePlaybackStore } from '../../store/playbackStore'
import { useAudioAnalysisStore } from '../../store/audioAnalysisStore'
import { useScrubOverlay } from '../../hooks/useScrubOverlay'
import './SpectrogramPane.css'

export function SpectrogramPane() {
  const containerRef = useRef<HTMLDivElement>(null)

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
    // fresh FFT pass (a new plugin instance has no cache), but it always
    // runs in the worker, and the observer below is debounced so a pane
    // being actively dragged only triggers one rebuild once it settles,
    // not once per resize frame.
    let currentPlugin: SpectrogramPlugin | null = null
    let debounceId: number | undefined
    let lastHeight = 0

    const buildSpectrogram = (height: number) => {
      if (currentPlugin) wavesurfer.unregisterPlugin(currentPlugin)
      currentPlugin = SpectrogramPlugin.create({
        height,
        scale: 'mel',
        colorMap: 'roseus',
        useWebWorker: true,
        labels: true,
        labelsBackground: 'rgba(0, 0, 0, 0.55)',
        labelsColor: '#c8c8c8',
      })
      wavesurfer.registerPlugin(currentPlugin)
    }

    lastHeight = container.clientHeight || 300
    buildSpectrogram(lastHeight)

    const resizeObserver = new ResizeObserver(([entry]) => {
      const height = Math.round(entry.contentRect.height)
      if (Math.abs(height - lastHeight) < 2) return
      lastHeight = height
      window.clearTimeout(debounceId)
      debounceId = window.setTimeout(() => buildSpectrogram(height), 250)
    })
    resizeObserver.observe(container)

    return () => {
      window.clearTimeout(debounceId)
      resizeObserver.disconnect()
      wavesurfer.destroy()
    }
  }, [channelData, audioDuration])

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
