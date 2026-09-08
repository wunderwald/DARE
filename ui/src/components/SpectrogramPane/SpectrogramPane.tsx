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

    wavesurfer.registerPlugin(
      SpectrogramPlugin.create({
        height: container.clientHeight || 300,
        scale: 'mel',
        colorMap: 'roseus',
        useWebWorker: true,
        labels: true,
        labelsBackground: 'rgba(0, 0, 0, 0.55)',
        labelsColor: '#c8c8c8',
      }),
    )

    return () => wavesurfer.destroy()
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
