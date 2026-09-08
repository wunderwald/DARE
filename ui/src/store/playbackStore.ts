import { create } from 'zustand'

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
  fps: number
  controller: VideoController | null

  setVideoFile: (file: File) => void
  setDuration: (duration: number) => void
  setCurrentTime: (time: number) => void
  setIsPlaying: (isPlaying: boolean) => void
  setFps: (fps: number) => void
  registerController: (controller: VideoController) => void
  unregisterController: () => void
}

export const usePlaybackStore = create<PlaybackState>((set, get) => ({
  videoUrl: null,
  videoFileName: null,
  duration: 0,
  currentTime: 0,
  isPlaying: false,
  fps: 30,
  controller: null,

  setVideoFile: (file) => {
    const previousUrl = get().videoUrl
    if (previousUrl) URL.revokeObjectURL(previousUrl)
    set({
      videoUrl: URL.createObjectURL(file),
      videoFileName: file.name,
      duration: 0,
      currentTime: 0,
      isPlaying: false,
    })
  },

  setDuration: (duration) => set({ duration }),
  setCurrentTime: (currentTime) => set({ currentTime }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setFps: (fps) => set({ fps: Math.max(1, fps) }),
  registerController: (controller) => set({ controller }),
  unregisterController: () => set({ controller: null }),
}))
