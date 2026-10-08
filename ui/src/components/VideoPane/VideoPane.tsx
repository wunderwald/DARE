import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react'
import { usePlaybackStore } from '../../store/playbackStore'
import type { VideoController } from '../../store/playbackStore'
import { useTimelineStore } from '../../store/timelineStore'
import type { EventLane } from '../../store/eventDetailsStore'
import { BoundingBoxOverlay } from './BoundingBoxOverlay'
import './VideoPane.css'

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '00:00.000'
  const minutes = Math.floor(seconds / 60)
  const secs = seconds - minutes * 60
  return `${String(minutes).padStart(2, '0')}:${secs.toFixed(3).padStart(6, '0')}`
}

// 0 means detection hasn't resolved yet (or failed). Whole-number rates (25, 30, 60…)
// show as-is; fractional ones (29.97, 23.976…) keep precision.
function formatFps(fps: number): string {
  if (fps <= 0) return '–'
  return Number.isInteger(fps) ? String(fps) : fps.toFixed(2)
}

// Used only to keep frame-stepping usable before the real rate is known; never shown.
const FALLBACK_STEP_FPS = 30

function PlayIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor">
      <path d="M6 4.5v11l9-5.5Z" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor">
      <rect x="5.5" y="4.5" width="3" height="11" rx="0.5" />
      <rect x="11.5" y="4.5" width="3" height="11" rx="0.5" />
    </svg>
  )
}

function StepBackIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor">
      <rect x="4" y="4.5" width="1.6" height="11" rx="0.4" />
      <path d="M15 4.5v11L7 10Z" />
    </svg>
  )
}

function StepForwardIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor">
      <rect x="14.4" y="4.5" width="1.6" height="11" rx="0.4" />
      <path d="M5 4.5v11l8-5.5Z" />
    </svg>
  )
}

export function VideoPane() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const scrubberRef = useRef<HTMLDivElement>(null)
  const isScrubbing = useRef(false)

  const [showBoundingBoxes, setShowBoundingBoxes] = useState(true)
  const [boundingBoxLane, setBoundingBoxLane] = useState<EventLane>('tracking')
  const annotationFrameCount = useTimelineStore((state) => state.frames.length)

  const videoUrl = usePlaybackStore((state) => state.videoUrl)
  const videoFileName = usePlaybackStore((state) => state.videoFileName)
  const isPlaying = usePlaybackStore((state) => state.isPlaying)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const duration = usePlaybackStore((state) => state.duration)
  const fps = usePlaybackStore((state) => state.fps)
  const controller = usePlaybackStore((state) => state.controller)

  // Register an imperative controller onto the shared store so the timeline
  // and the global keyboard shortcuts can drive this exact <video> element
  // without routing raw playback state through Zustand (which would either
  // lag behind the real element or cause feedback loops on seek).
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const clamp = (time: number) => Math.min(Math.max(time, 0), video.duration || 0)

    const videoController: VideoController = {
      play: () => {
        void video.play()
      },
      pause: () => video.pause(),
      togglePlay: () => {
        if (video.paused) void video.play()
        else video.pause()
      },
      seek: (time) => {
        video.currentTime = clamp(time)
      },
      stepFrame: (direction) => {
        video.pause()
        const fps = usePlaybackStore.getState().fps || FALLBACK_STEP_FPS
        video.currentTime = clamp(video.currentTime + direction / fps)
      },
      skip: (deltaSeconds) => {
        video.currentTime = clamp(video.currentTime + deltaSeconds)
      },
    }

    usePlaybackStore.getState().registerController(videoController)
    return () => usePlaybackStore.getState().unregisterController()
  }, [videoUrl])

  // Mirror the element's actual playback state into the store. `timeupdate`
  // fires only a few times a second, so while playing we sample on
  // animation frames instead for a smooth, precise playhead.
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const { setCurrentTime, setIsPlaying, setDuration } = usePlaybackStore.getState()

    let rafId: number | null = null
    const sample = () => {
      setCurrentTime(video.currentTime)
      rafId = requestAnimationFrame(sample)
    }

    const handlePlay = () => {
      setIsPlaying(true)
      rafId = requestAnimationFrame(sample)
    }
    const handlePause = () => {
      setIsPlaying(false)
      if (rafId !== null) cancelAnimationFrame(rafId)
      rafId = null
      setCurrentTime(video.currentTime)
    }
    const handleLoadedMetadata = () => setDuration(video.duration)
    const handleSeeked = () => setCurrentTime(video.currentTime)

    video.addEventListener('play', handlePlay)
    video.addEventListener('pause', handlePause)
    video.addEventListener('ended', handlePause)
    video.addEventListener('loadedmetadata', handleLoadedMetadata)
    video.addEventListener('seeked', handleSeeked)

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      video.removeEventListener('play', handlePlay)
      video.removeEventListener('pause', handlePause)
      video.removeEventListener('ended', handlePause)
      video.removeEventListener('loadedmetadata', handleLoadedMetadata)
      video.removeEventListener('seeked', handleSeeked)
    }
  }, [videoUrl])

  const handlePickFile = () => fileInputRef.current?.click()

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) usePlaybackStore.getState().setVideoFile(file)
    event.target.value = ''
  }

  // Scrubber: a draggable dot on a progress bar, seeking the same shared
  // controller the timeline uses, so both playheads move together.
  const timeFromClientX = useCallback(
    (clientX: number) => {
      const element = scrubberRef.current
      if (!element || duration <= 0) return 0
      const rect = element.getBoundingClientRect()
      const ratio = (clientX - rect.left) / rect.width
      return Math.min(Math.max(ratio, 0), 1) * duration
    },
    [duration],
  )

  const handleScrubberPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!controller || duration <= 0) return
    isScrubbing.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    controller.seek(timeFromClientX(event.clientX))
  }

  const handleScrubberPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing.current || !controller) return
    controller.seek(timeFromClientX(event.clientX))
  }

  const handleScrubberPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    isScrubbing.current = false
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const playedRatio = duration > 0 ? currentTime / duration : 0

  return (
    <div className="video-pane">
      <div className="video-pane__toolbar">
        <button type="button" onClick={handlePickFile}>
          Open Video…
        </button>
        <span className="video-pane__filename">{videoFileName ?? 'No video loaded'}</span>
        <input ref={fileInputRef} type="file" accept="video/*" hidden onChange={handleFileChange} />

        <div className="video-pane__bbox-controls">
          {showBoundingBoxes && annotationFrameCount > 0 && (
            <select
              className="video-pane__bbox-lane"
              value={boundingBoxLane}
              onChange={(event) => setBoundingBoxLane(event.target.value as EventLane)}
              title="Which lane's event data to show when hovering a bounding box"
            >
              <option value="tracking">Tracking</option>
              <option value="behaviour">Behaviour</option>
            </select>
          )}
          <label
            className="video-pane__bbox-toggle"
            title={annotationFrameCount === 0 ? 'No annotation data loaded' : undefined}
          >
            <input
              type="checkbox"
              checked={showBoundingBoxes}
              disabled={annotationFrameCount === 0}
              onChange={(event) => setShowBoundingBoxes(event.target.checked)}
            />
            Show bounding boxes
          </label>
        </div>
      </div>

      <div ref={stageRef} className="video-pane__stage">
        {videoUrl ? (
          <video ref={videoRef} src={videoUrl} className="video-pane__video" playsInline />
        ) : (
          <div className="video-pane__placeholder">Open a video file to begin</div>
        )}
        <BoundingBoxOverlay
          videoRef={videoRef}
          stageRef={stageRef}
          show={showBoundingBoxes}
          lane={boundingBoxLane}
          videoUrl={videoUrl}
        />
      </div>

      <div
        ref={scrubberRef}
        className="video-pane__scrubber"
        onPointerDown={handleScrubberPointerDown}
        onPointerMove={handleScrubberPointerMove}
        onPointerUp={handleScrubberPointerUp}
      >
        <div className="video-pane__scrubber-track" />
        <div className="video-pane__scrubber-fill" style={{ width: `${playedRatio * 100}%` }} />
        <div className="video-pane__scrubber-dot" style={{ left: `${playedRatio * 100}%` }} />
      </div>

      <div className="video-pane__transport">
        <button
          type="button"
          className="video-pane__skip"
          disabled={!controller}
          onClick={() => controller?.skip(-10)}
          title="Back 10 seconds"
        >
          −10s
        </button>
        <button
          type="button"
          disabled={!controller}
          onClick={() => controller?.stepFrame(-1)}
          title="Previous frame"
        >
          <StepBackIcon />
        </button>
        <button
          type="button"
          disabled={!controller}
          onClick={() => controller?.togglePlay()}
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          disabled={!controller}
          onClick={() => controller?.stepFrame(1)}
          title="Next frame"
        >
          <StepForwardIcon />
        </button>
        <button
          type="button"
          className="video-pane__skip"
          disabled={!controller}
          onClick={() => controller?.skip(10)}
          title="Forward 10 seconds"
        >
          +10s
        </button>

        <span className="video-pane__time">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <div className="video-pane__fps">
          FPS
          <span className="video-pane__fps-value">{formatFps(fps)}</span>
        </div>
      </div>
    </div>
  )
}
