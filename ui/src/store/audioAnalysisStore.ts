import { create } from 'zustand'

export type AudioAnalysisStatus = 'idle' | 'decoding' | 'ready' | 'error'

interface AudioAnalysisState {
  status: AudioAnalysisStatus
  /** Full-resolution PCM per channel, shared by every visualization so audio is decoded once. */
  channelData: Float32Array[] | null
  duration: number
  errorMessage: string | null

  setDecoding: () => void
  setReady: (channelData: Float32Array[], duration: number) => void
  setError: (message: string) => void
  reset: () => void
}

export const useAudioAnalysisStore = create<AudioAnalysisState>((set) => ({
  status: 'idle',
  channelData: null,
  duration: 0,
  errorMessage: null,

  setDecoding: () => set({ status: 'decoding', errorMessage: null }),
  setReady: (channelData, duration) => set({ status: 'ready', channelData, duration, errorMessage: null }),
  setError: (message) => set({ status: 'error', errorMessage: message, channelData: null }),
  reset: () => set({ status: 'idle', channelData: null, duration: 0, errorMessage: null }),
}))
