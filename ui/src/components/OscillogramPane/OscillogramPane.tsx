import { useEffect, useRef } from 'react'
import WaveSurfer from 'wavesurfer.js'
import { usePlaybackStore } from '../../store/playbackStore'
import { useAudioAnalysisStore } from '../../store/audioAnalysisStore'
import { useScrubOverlay } from '../../hooks/useScrubOverlay'
import './OscillogramPane.css'

export function OscillogramPane() {
  const containerRef = useRef<HTMLDivElement>(null)
  const wavesurferRef = useRef<WaveSurfer | null>(null)

  const status = useAudioAnalysisStore((state) => state.status)
  const errorMessage = useAudioAnalysisStore((state) => state.errorMessage)
  const channelData = useAudioAnalysisStore((state) => state.channelData)
  const audioDuration = useAudioAnalysisStore((state) => state.duration)
  const videoDuration = usePlaybackStore((state) => state.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)

  const duration = videoDuration > 0 ? videoDuration : audioDuration
  const { onPointerDown, onPointerMove, onPointerUp } = useScrubOverlay(containerRef, duration)

  useEffect(() => {
    const container = containerRef.current
    if (!container || !channelData || audioDuration <= 0) return

    const wavesurfer = WaveSurfer.create({
      container,
      backend: 'WebAudio',
      height: 'auto',
      peaks: channelData,
      duration: audioDuration,
      interact: false,
      normalize: true,
      waveColor: '#4fd1ff',
      progressColor: '#4fd1ff',
      cursorWidth: 0,
    })

    wavesurferRef.current = wavesurfer
    return () => {
      wavesurfer.destroy()
      wavesurferRef.current = null
    }
  }, [channelData, audioDuration])

  // Keeps wavesurfer's own progress mask aligned with the shared playhead;
  // our own overlay below draws the visible line.
  useEffect(() => {
    wavesurferRef.current?.setTime(currentTime)
  }, [currentTime])

  const playheadLeft = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className="oscillogram-pane">
      {status === 'ready' ? (
        <div className="oscillogram-pane__stage">
          <div
            ref={containerRef}
            className="oscillogram-pane__canvas-host"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
          <div className="oscillogram-pane__playhead" style={{ left: `${playheadLeft}%` }} />
        </div>
      ) : (
        <div className="oscillogram-pane__placeholder">
          {status === 'decoding'
            ? 'Decoding audio…'
            : status === 'error'
              ? (errorMessage ?? 'Failed to decode audio')
              : 'Open a video to see its waveform'}
        </div>
      )}
    </div>
  )
}
