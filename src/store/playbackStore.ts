import { create } from 'zustand'
import { detectVideoFrameRate } from './videoFrameRate'

/**
 * Imperative handle onto the actual <video> element, registered by
 * VideoPane. Playback needs to be driven directly on the element (for
 * precision and to avoid feedback loops) rather than through reactive
 * store state; the timeline and global keyboard shortcuts call through
 * this instead of touching the DOM themselves.
 */
export interface VideoController {
  play: () => void
  pause: () => void
  togglePlay: () => void
  seek: (time: number) => void
  stepFrame: (direction: 1 | -1) => void
  skip: (deltaSeconds: number) => void
}

interface PlaybackState {
  videoUrl: string | null
  videoFileName: string | null
  duration: number
  currentTime: number
  isPlaying: boolean
  /** 0 means "not yet known" — detection hasn't resolved (or failed) for the current video. */
  fps: number
  controller: VideoController | null
  /** True from the moment a video starts loading (a file picked, or the dev test data being
   * fetched) until its first frame is ready, or loading failed — VideoPane shows "Loading…". */
  videoLoading: boolean

  setVideoFile: (file: File) => void
  setVideoLoading: (videoLoading: boolean) => void
  setDuration: (duration: number) => void
  setCurrentTime: (time: number) => void
  setIsPlaying: (isPlaying: boolean) => void
  setFps: (fps: number) => void
  registerController: (controller: VideoController) => void
  unregisterController: () => void
}

// Not part of the store's own state: a plain closure variable is enough to let an
// in-flight frame-rate detection recognise it's been superseded by a newer video
// and discard its result, without exposing this bookkeeping as public state.
let videoLoadId = 0

export const usePlaybackStore = create<PlaybackState>((set, get) => ({
  videoUrl: null,
  videoFileName: null,
  duration: 0,
  currentTime: 0,
  isPlaying: false,
  fps: 0,
  controller: null,
  videoLoading: false,

  setVideoFile: (file) => {
    const previousUrl = get().videoUrl
    if (previousUrl) URL.revokeObjectURL(previousUrl)

    videoLoadId += 1
    const loadId = videoLoadId

    set({
      videoUrl: URL.createObjectURL(file),
      videoFileName: file.name,
      duration: 0,
      currentTime: 0,
      isPlaying: false,
      // Cleared rather than left at the previous video's value, which would
      // otherwise be shown (and used for frame-stepping) as if it were
      // already confirmed for this new file.
      fps: 0,
      // Cleared by VideoPane once the <video> element has its first frame (or errors).
      videoLoading: true,
    })

    // The <video> element's own duration/dimensions are available as soon as
    // metadata loads, but the real frame rate isn't exposed by any HTML
    // media API — it has to be read out of the file's container metadata
    // directly, which takes a moment, hence applying it asynchronously here.
    void detectVideoFrameRate(file).then((detectedFps) => {
      if (detectedFps && loadId === videoLoadId) get().setFps(detectedFps)
    })
  },

  setVideoLoading: (videoLoading) => set({ videoLoading }),
  setDuration: (duration) => set({ duration }),
  setCurrentTime: (currentTime) => set({ currentTime }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setFps: (fps) => set({ fps: Math.max(1, fps) }),
  registerController: (controller) => set({ controller }),
  unregisterController: () => set({ controller: null }),
}))
